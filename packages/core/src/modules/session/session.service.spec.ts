import { join } from "node:path";

import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { AGENT_PLUGIN_PORT } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { LockedFolders } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import {
  SessionAlreadyRunningException,
  SessionConversationNotFoundException,
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionOffException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  type NewSession,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { archiveSession } from "@repo/core/test-utils/archive-testing";
import {
  choiceSource,
  CLAUDE_ACCOUNT_ROOT,
  claudeAccountFakes,
  type ClaudeAccountFakes,
  type FakeChoiceSource,
} from "@repo/core/test-utils/claude-account-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { PLUGIN_CLONE } from "@repo/core/test-utils/organisation-plugin-testing";
import {
  bootTaskCreation,
  FAKE_GIT,
  FAKE_CLAUDE,
  fakeProcessesOf,
  NO_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";
const FIRST = "0190a3c2-7b1e-7c00-9000-000000000001";
const SECOND = "0190a3c2-7b1e-7c00-9000-000000000002";
const THIRD = "0190a3c2-7b1e-7c00-9000-000000000003";
const CLEAN = { code: 0, signal: null, error: null };
const CRASH = { code: 1, signal: null, error: null };
const LOCKED_FOLDER = "/worktrees/fix-login/.verdikt/tasks/fix-login";
const MOVED = "9d2c1b0a-1111-4222-8333-444455556666";
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function newSession(input: Partial<NewSession> = {}): NewSession {
  return {
    id: FIRST,
    taskId: TASK,
    prompt: "Fix the login\nIt fails on Safari.",
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    ...input,
  };
}

describe("SessionService", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let processes: ProcessService;
  let port: ReturnType<typeof fakeProcessesOf>;

  async function boot(
    overrides: { provide: symbol; useValue: unknown }[] = [],
  ): Promise<void> {
    bed = await bootTaskCreation({ overrides });
    sessions = bed.module.get(SessionService);
    processes = bed.module.get(ProcessService);
    port = fakeProcessesOf(bed.module);
  }

  function runClaude(sessionId: string) {
    return processes.start({
      owner: { kind: "session", id: sessionId },
      command: FAKE_CLAUDE.path,
      args: [],
      cwd: "/work",
    });
  }

  afterEach(async () => {
    await bed.module.close();
  });

  async function startWithHooks(): Promise<string> {
    let given = "";
    await sessions.start({ sessionId: FIRST }, (start) => {
      given = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
    return given;
  }

  async function resumed(): Promise<string[]> {
    await sessions.ended(FIRST, CLEAN);
    await sessions.turn(FIRST, "on");
    let args: string[] = [];
    await sessions.start({ sessionId: FIRST }, (start) => {
      args = start.args;
      return Promise.resolve(null);
    });
    return args;
  }

  async function firstListed() {
    return (await sessions.forTasks([TASK])).get(TASK)?.[0];
  }

  async function statusOf(): Promise<string | undefined> {
    return (await sessions.forTasks([TASK])).get(TASK)?.[0]?.status;
  }

  async function settled(status: string): Promise<void> {
    await vi.waitFor(async () => {
      await expect(storedStatusOf()).resolves.toBe(status);
    });
  }

  async function archive(sessionId: string): Promise<void> {
    await archiveSession(bed.module, { sessionId, at: bed.clock.now() });
  }

  async function storedStatusOf(): Promise<string | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(FIRST))?.status;
  }

  describe("with Claude Code installed", () => {
    beforeEach(async () => {
      await boot();
    });

    it("creates a session on, idle, titled by its prompt and active from now", async () => {
      await expect(sessions.create(newSession())).resolves.toEqual({
        id: FIRST,
        title: "Fix the login",
        status: "idle",
        markedUnread: false,
        state: "on",
        lastActiveAt: bed.clock.now(),
        conversationMissing: false,
      });
    });

    it("refuses a session id already taken", async () => {
      await sessions.create(newSession());

      await expect(sessions.create(newSession())).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
    });

    it("keeps a rename over the short title that comes after it", async () => {
      const printed = Promise.withResolvers<{
        kind: "answered";
        text: string;
      }>();
      bed.claudeCode.answerPrints(printed.promise);
      await sessions.create(newSession());
      await vi.waitFor(() => {
        expect(bed.claudeCode.asked).toHaveLength(1);
      });

      await sessions.rename(FIRST, "  Safari login  ");
      printed.resolve({ kind: "answered", text: "Login crash" });
      await vi.waitFor(() => {
        expect(bed.logger.messages("info")).toContain(
          "the short title came after the title of its session changed",
        );
      });

      await expect(firstListed()).resolves.toMatchObject({
        title: "Safari login",
      });
    });

    it("lists the sessions of each task asked for, the most recent first", async () => {
      await sessions.create(newSession());
      bed.clock.advance(1000);
      await sessions.create(newSession({ id: SECOND, prompt: "Write tests" }));
      await sessions.create(
        newSession({ id: THIRD, taskId: OTHER_TASK, prompt: "Elsewhere" }),
      );

      const found = await sessions.forTasks([TASK]);

      expect([...found.keys()]).toEqual([TASK]);
      expect(found.get(TASK)?.map((session) => session.title)).toEqual([
        "Write tests",
        "Fix the login",
      ]);
    });

    it("counts every session of each task asked for, the archived ones too, and leaves the archived ones out of its lists", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND, prompt: "Write tests" }));
      await sessions.create(
        newSession({ id: THIRD, taskId: OTHER_TASK, prompt: "Elsewhere" }),
      );
      await archive(FIRST);

      const counts = await sessions.countsFor([TASK, OTHER_TASK]);

      expect(Object.fromEntries(counts)).toEqual({
        [TASK]: 2,
        [OTHER_TASK]: 1,
      });
      expect(
        (await sessions.forTasks([TASK])).get(TASK)?.map((one) => one.id),
      ).toEqual([SECOND]);
    });

    it("lists the archived sessions with their task and date, the latest first", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND, prompt: "Write tests" }));
      await sessions.create(
        newSession({ id: THIRD, taskId: OTHER_TASK, prompt: "Elsewhere" }),
      );
      const first = bed.clock.now();
      await archive(FIRST);
      bed.clock.advance(1000);
      await archive(THIRD);

      await expect(sessions.archived()).resolves.toEqual([
        {
          id: THIRD,
          title: "Elsewhere",
          taskId: OTHER_TASK,
          archivedAt: bed.clock.now(),
        },
        { id: FIRST, title: "Fix the login", taskId: TASK, archivedAt: first },
      ]);
    });

    it("archives a session on and turns it off, its claude reaped, and keeps the other sessions of its task", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND, prompt: "Write tests" }));
      await runClaude(FIRST);

      await sessions.archive(FIRST);

      expect(processes.isOwnerLive({ kind: "session", id: FIRST })).toBe(false);
      expect(
        (await sessions.forTasks([TASK])).get(TASK)?.map((one) => one.id),
      ).toEqual([SECOND]);
      await expect(sessions.archived()).resolves.toEqual([
        {
          id: FIRST,
          title: "Fix the login",
          taskId: TASK,
          archivedAt: bed.clock.now(),
        },
      ]);
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      await expect(repository.getById(FIRST)).resolves.toMatchObject({
        state: "off",
      });
    });

    it("archives a session already off", async () => {
      await sessions.create(newSession());
      await sessions.turn(FIRST, "off");

      await sessions.archive(FIRST);

      await expect(sessions.archived()).resolves.toMatchObject([
        { id: FIRST, archivedAt: bed.clock.now() },
      ]);
    });

    it("changes nothing when the session is already archived", async () => {
      await sessions.create(newSession());
      const first = bed.clock.now();
      await sessions.archive(FIRST);
      bed.clock.advance(1000);

      await sessions.archive(FIRST);

      await expect(sessions.archived()).resolves.toMatchObject([
        { id: FIRST, archivedAt: first },
      ]);
    });

    it("refuses to archive a session it does not know", async () => {
      await expect(sessions.archive(FIRST)).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
    });

    it("starts a session first with the conversation's id it imposes, its choices and its prompt", async () => {
      await sessions.create(
        newSession({ permissionMode: "accept-edits", fastMode: true }),
      );

      const start = await sessions.startOf(FIRST);

      expect(start).toEqual({
        taskId: TASK,
        command: FAKE_CLAUDE.path,
        args: [
          "--session-id",
          expect.stringMatching(UUID_V4),
          "--permission-mode",
          "acceptEdits",
          "--model",
          "opus",
          "--effort",
          "high",
          "--settings",
          expect.stringContaining('"fastMode":true'),
          "--append-system-prompt",
          expect.stringMatching(/^You are running inside Verdikt/u),
          "--",
          "Fix the login\nIt fails on Safari.",
        ],
        env: {
          VERDIKT_HOOK_TOKEN: expect.stringMatching(/^[\w-]{43}$/u),
          VERDIKT_HOOK_URL: expect.stringMatching(
            /^http:\/\/127\.0\.0\.1:\d+$/u,
          ),
        },
      });
      expect(start.args[1]).not.toBe(FIRST);
      expect(sessions.environmentNamesOf(FIRST)).toEqual(
        expect.arrayContaining([
          "PATH",
          "VERDIKT_HOOK_TOKEN",
          "VERDIKT_HOOK_URL",
        ]),
      );
      expect(sessions.environmentNamesOf(SECOND)).not.toContain(
        "VERDIKT_HOOK_TOKEN",
      );
    });

    it("resumes the same conversation once a start went through, and keeps when", async () => {
      await sessions.create(newSession());
      const conversation = (await sessions.startOf(FIRST)).args[1];
      bed.clock.advance(5000);

      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      expect((await sessions.startOf(FIRST)).args.slice(0, 2)).toEqual([
        "--resume",
        conversation,
      ]);
      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.lastActiveAt).toEqual(bed.clock.now());
    });

    it("starts a session made for a step on the step's prompt and choices, titles it by that prompt, then forgets the prompt once started", async () => {
      await sessions.create(newSession({ prompt: "add a button" }), {
        index: 0,
        prompt: "/research add a button",
        model: "haiku",
        effort: "low",
        instruction: null,
      });

      const first = await sessions.startOf(FIRST);
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      const again = await sessions.startOf(FIRST);

      expect(first.args.slice(2, 4)).toEqual(["--model", "haiku"]);
      expect(first.args.slice(-2)).toEqual(["--", "/research add a button"]);
      expect(again.args).not.toContain("--");
      expect((await firstListed())?.title).toBe("/research add a button");
    });

    it("starts a step in a new session of the same task, with a fresh conversation, the step's prompt, model and effort, and the previous session's permission mode and fast mode", async () => {
      await sessions.create(
        newSession({ permissionMode: "ask", fastMode: true }),
      );
      const conversation = (await sessions.startOf(FIRST)).args[1];
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      const created = await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          index: 1,
          prompt: "/implement add a button",
          model: "sonnet",
          effort: "max",
          instruction: "End with the marker.",
        },
      });

      expect(created).toMatchObject({ id: SECOND, state: "on" });
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      await expect(repository.getById(SECOND)).resolves.toMatchObject({
        taskId: TASK,
        permissionMode: "ask",
        fastMode: true,
        started: false,
      });
      const step = await sessions.startOf(SECOND);
      expect(step.args[0]).toBe("--session-id");
      expect(step.args[1]).not.toBe(conversation);
      expect(step.args.slice(2, 8)).toEqual([
        "--permission-mode",
        "default",
        "--model",
        "sonnet",
        "--effort",
        "max",
      ]);
      expect(step.args).toContain("--system-prompt-snapshot");
      expect(step.args.slice(-2)).toEqual(["--", "/implement add a button"]);
    });

    it("turns the previous step's session off and hangs up its running claude", async () => {
      await sessions.create(newSession());
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      const { pid } = await runClaude(FIRST);

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          index: 1,
          prompt: "/implement",
          model: "opus",
          effort: "high",
          instruction: null,
        },
      });

      expect(port.signals).toEqual([
        { target: { pgid: pid }, signal: "SIGHUP" },
      ]);
      await sessions.ended(FIRST, CLEAN);
      const listed = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed.map(({ id, state }) => ({ id, state }))).toEqual(
        expect.arrayContaining([
          { id: FIRST, state: "off" },
          { id: SECOND, state: "on" },
        ]),
      );
    });

    it("tells a step session waiting for its first start, and not once it started", async () => {
      await sessions.create(newSession());
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          index: 1,
          prompt: "/implement",
          model: "opus",
          effort: "high",
          instruction: null,
        },
      });

      await expect(sessions.waitsForStepStart(SECOND)).resolves.toBe(true);
      await sessions.start({ sessionId: SECOND }, () => Promise.resolve(null));
      await expect(sessions.waitsForStepStart(SECOND)).resolves.toBe(false);
    });

    it("creates no step session for a session that does not exist", async () => {
      await expect(
        sessions.startStep(FIRST, {
          sessionId: SECOND,
          step: {
            index: 1,
            prompt: "/implement",
            model: "opus",
            effort: "high",
            instruction: null,
          },
        }),
      ).rejects.toThrow("no session has this id");
      await expect(sessions.titleOf(SECOND)).resolves.toBeNull();
    });

    it("refuses to start a session that is off", async () => {
      await sessions.create(newSession());
      await sessions.ended(FIRST, CLEAN);

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionOffException,
      );
    });

    it("refuses to start an archived session, even one that was on", async () => {
      await sessions.create(newSession());
      await archive(FIRST);

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionOffException,
      );
      await expect(
        sessions.start({ sessionId: FIRST }, () => Promise.resolve(null)),
      ).rejects.toBeInstanceOf(SessionOffException);
    });

    it("locks the session of a picked-up task to its task folder", async () => {
      await sessions.create(newSession());

      const start = await sessions.startOf(FIRST, {
        lockOf: () =>
          Promise.resolve({ kind: "folder", folder: LOCKED_FOLDER }),
      });

      expect(start.args).toContainEqual(
        expect.stringContaining(`"denyWrite":["${LOCKED_FOLDER}"]`),
      );
    });

    it("refuses to start the session of a picked-up task while its task folder is not known, rather than start it unlocked", async () => {
      await sessions.create(newSession());
      const notReady: LockedFolders = {
        lockOf: () => Promise.resolve({ kind: "folder", folder: null }),
      };
      const start = vi.fn(() => Promise.resolve(null));

      await expect(sessions.startOf(FIRST, notReady)).rejects.toBeInstanceOf(
        SessionLockNotReadyException,
      );
      await expect(
        sessions.start({ sessionId: FIRST, folders: notReady }, start),
      ).rejects.toBeInstanceOf(SessionLockNotReadyException);
      expect(start).not.toHaveBeenCalled();
    });

    it("refuses with SESSION.TASK_PUT_DOWN to start the session of a task put down", async () => {
      await sessions.create(newSession());
      const putDown: LockedFolders = {
        lockOf: () => Promise.resolve({ kind: "refused", reason: "put-down" }),
      };
      const start = vi.fn(() => Promise.resolve(null));

      await expect(sessions.startOf(FIRST, putDown)).rejects.toBeInstanceOf(
        SessionTaskPutDownException,
      );
      await expect(
        sessions.start({ sessionId: FIRST, folders: putDown }, start),
      ).rejects.toBeInstanceOf(SessionTaskPutDownException);
      expect(start).not.toHaveBeenCalled();
    });

    it.each(["archived", "gone"] as const)(
      "refuses with SESSION.MEMBER_TASK_GONE to start the session of a picked-up task whose member task is %s",
      async (reason) => {
        await sessions.create(newSession());
        const ended: LockedFolders = {
          lockOf: () => Promise.resolve({ kind: "refused", reason }),
        };
        const start = vi.fn(() => Promise.resolve(null));

        await expect(sessions.startOf(FIRST, ended)).rejects.toBeInstanceOf(
          SessionMemberTaskGoneException,
        );
        await expect(
          sessions.start({ sessionId: FIRST, folders: ended }, start),
        ).rejects.toBeInstanceOf(SessionMemberTaskGoneException);
        expect(start).not.toHaveBeenCalled();
      },
    );

    it("refuses to start a session whose claude is still running", async () => {
      await sessions.create(newSession());
      await runClaude(FIRST);

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionAlreadyRunningException,
      );
    });

    it("refuses a session it does not have", async () => {
      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
      await expect(sessions.turn(FIRST, "off")).rejects.toBeInstanceOf(
        ArgumentInvalidException,
      );
    });

    it("turns a session off, then hangs up its claude, and gives back its task", async () => {
      await sessions.create(newSession());
      const { pid } = await runClaude(FIRST);

      await expect(sessions.turn(FIRST, "off")).resolves.toBe(TASK);

      expect(port.signals[0]).toEqual({
        target: { pgid: pid },
        signal: "SIGHUP",
      });
      expect(processes.isOwnerLive({ kind: "session", id: FIRST })).toBe(false);
      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.state).toBe("off");
    });

    it("turns a session back on without touching any process", async () => {
      await sessions.create(newSession());
      await sessions.turn(FIRST, "off");
      const reap = vi.spyOn(processes, "reapOwner");

      await sessions.turn(FIRST, "on");

      expect(reap).not.toHaveBeenCalled();
      await expect(sessions.startOf(FIRST)).resolves.toHaveProperty(
        "taskId",
        TASK,
      );
    });

    it("turns off every session of a task and reaps each, and leaves other tasks alone", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND }));
      await sessions.create(newSession({ id: THIRD, taskId: OTHER_TASK }));
      await runClaude(FIRST);
      await runClaude(SECOND);

      await sessions.turnOffAll(TASK);

      const found = await sessions.forTasks([TASK, OTHER_TASK]);
      expect(found.get(TASK)?.map((session) => session.state)).toEqual([
        "off",
        "off",
      ]);
      expect(found.get(OTHER_TASK)?.map((session) => session.state)).toEqual([
        "on",
      ]);
      expect(processes.isOwnerLive({ kind: "session", id: FIRST })).toBe(false);
      expect(processes.isOwnerLive({ kind: "session", id: SECOND })).toBe(
        false,
      );
    });

    it("turns a session off when its claude ended", async () => {
      await sessions.create(newSession());

      await sessions.ended(FIRST, CLEAN);

      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.state).toBe("off");
    });

    it("keeps a session turned back on when the claude a turn off hung up ends late, and turns the next one off when it ends", async () => {
      await sessions.create(newSession());
      await sessions.turn(FIRST, "off");
      await sessions.turn(FIRST, "on");

      await sessions.ended(FIRST, CLEAN);

      const [kept] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(kept?.state).toBe("on");
      await sessions.ended(FIRST, CLEAN);
      const [ended] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(ended?.state).toBe("off");
    });

    it("turns off a session whose claude, started after a turn off, ends", async () => {
      await sessions.create(newSession());
      await sessions.turn(FIRST, "off");
      await sessions.turn(FIRST, "on");
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      await sessions.ended(FIRST, CLEAN);

      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.state).toBe("off");
    });

    it("keeps both a start and an end that land at once", async () => {
      await sessions.create(newSession());

      await Promise.all([
        sessions.start({ sessionId: FIRST }, () => Promise.resolve(null)),
        sessions.ended(FIRST, CLEAN),
      ]);

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionOffException,
      );
      await sessions.turn(FIRST, "on");
      expect((await sessions.startOf(FIRST)).args[0]).toBe("--resume");
    });

    it("keeps changing a session after a change failed", async () => {
      await sessions.create(newSession());
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      vi.spyOn(repository, "save").mockRejectedValueOnce(
        new Error("disk full"),
      );

      await expect(sessions.ended(FIRST, CLEAN)).rejects.toThrow("disk full");
      await sessions.ended(FIRST, CLEAN);

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionOffException,
      );
    });

    it("logs a start it could not keep, and still gives what the start gave", async () => {
      await sessions.create(newSession());
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      vi.spyOn(repository, "save").mockRejectedValueOnce(
        new Error("disk full"),
      );

      await expect(
        sessions.start({ sessionId: FIRST }, () => Promise.resolve("spawned")),
      ).resolves.toBe("spawned");

      expect(bed.logger.messages("error")).toContain(
        "the start of a session could not be kept",
      );
    });

    it("turns every session off when the host starts", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND, taskId: OTHER_TASK }));

      await sessions.onApplicationBootstrap();

      const found = await sessions.forTasks([TASK, OTHER_TASK]);
      expect(
        [...found.values()].flat().map((session) => session.state),
      ).toEqual(["off", "off"]);
    });

    it("logs the sessions it could not turn off when the host starts, and goes on", async () => {
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      vi.spyOn(repository, "turnEveryOff").mockRejectedValueOnce(
        new Error("disk full"),
      );

      await sessions.onApplicationBootstrap();

      expect(bed.logger.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: "the sessions left on could not be turned off",
          }),
        ]),
      );
    });
  });

  describe("with the organisation plugin cloned", () => {
    beforeEach(async () => {
      bed = await bootTaskCreation({ plugin: { namespace: "northwind" } });
      sessions = bed.module.get(SessionService);
    });

    it("hands Claude Code the plugin clone, so the organisation skills can be called", async () => {
      await sessions.create(newSession());

      const { args } = await sessions.startOf(FIRST);

      expect(
        args.slice(
          args.indexOf("--plugin-dir"),
          args.indexOf("--plugin-dir") + 2,
        ),
      ).toEqual(["--plugin-dir", PLUGIN_CLONE]);
    });
  });

  describe("with the app's executable known", () => {
    const EXECUTABLE = "/Applications/Verdikt.app/Contents/MacOS/Verdikt";

    it("hands Claude Code the agent plugin after the organisation plugin, so the agent can run verdikt", async () => {
      bed = await bootTaskCreation({
        plugin: { namespace: "northwind" },
        env: { VERDIKT_AGENT_COMMAND_EXECUTABLE: EXECUTABLE },
      });
      sessions = bed.module.get(SessionService);
      await sessions.create(newSession());

      const { args } = await sessions.startOf(FIRST);

      const dirs = args.flatMap((arg, index) =>
        arg === "--plugin-dir" ? [args[index + 1]] : [],
      );
      expect(dirs).toEqual([
        PLUGIN_CLONE,
        expect.stringMatching(/agent-plugin$/),
      ]);
    });

    it("starts the session without the agent plugin when it cannot be written, and logs it", async () => {
      await boot([
        {
          provide: AGENT_PLUGIN_PORT,
          useValue: { ensure: () => Promise.reject(new Error("disk full")) },
        },
      ]);
      await sessions.create(newSession());

      const { args } = await sessions.startOf(FIRST);

      expect(args).not.toContain("--plugin-dir");
      expect(bed.logger.messages("warn")).toContain(
        "the agent plugin could not be written",
      );
    });
  });

  it("hands Claude Code no plugin while no organisation plugin is cloned", async () => {
    await boot();
    await sessions.create(newSession());

    const { args } = await sessions.startOf(FIRST);

    expect(args).not.toContain("--plugin-dir");
  });

  describe("the status of a session", () => {
    let receiver: FakeHookReceiverAdapter;
    let token: string;

    beforeEach(async () => {
      await boot();
      const found = bed.module.get<symbol, unknown>(HOOK_RECEIVER_PORT, {
        strict: false,
      });
      if (!(found instanceof FakeHookReceiverAdapter)) {
        throw new TypeError("the bed does not run the fake hook receiver");
      }
      receiver = found;
      await sessions.create(newSession());
      token = await startWithHooks();
    });

    function deliver(event: string, body: object = {}): void {
      receiver.deliver({ token, event, body });
    }

    it("listens for hooks only once a session starts, and passes the token in the environment, never in the arguments", async () => {
      expect(receiver.listens).toBe(1);
      const start = await sessions.startOf(FIRST);

      expect(start.args.join(" ")).not.toContain(token);
      expect(start.env.VERDIKT_HOOK_TOKEN).not.toBe(token);
      expect(receiver.admitted()).toContain(start.env.VERDIKT_HOOK_TOKEN);
      expect(receiver.admitted()).not.toContain(token);
    });

    it("passes hooks that report to the receiver in the one --settings", async () => {
      const start = await sessions.startOf(FIRST);
      const settings: unknown = JSON.parse(
        start.args[start.args.indexOf("--settings") + 1] ?? "",
      );

      expect(settings).toHaveProperty(
        ["hooks", "Stop", 0, "hooks", 0, "url"],
        "http://127.0.0.1:1/hook/Stop",
      );
    });

    it("turns working on a report, unread when the reply ends unseen, and keeps it", async () => {
      deliver("UserPromptSubmit");
      await settled("working");
      await expect(statusOf()).resolves.toBe("working");

      deliver("Stop");

      await settled("unread");
      await expect(statusOf()).resolves.toBe("unread");
    });

    it("ends a reply idle on the session the page shows, and reads an unread session once it is shown", async () => {
      await sessions.view(FIRST);
      deliver("UserPromptSubmit");
      deliver("Stop");
      await settled("idle");

      await sessions.view(null);
      deliver("UserPromptSubmit");
      deliver("Stop");
      await settled("unread");
      await sessions.view(FIRST);

      await expect(storedStatusOf()).resolves.toBe("idle");
    });

    it("is active again when a reply starts and ends", async () => {
      bed.clock.advance(60_000);
      deliver("UserPromptSubmit");
      await settled("working");

      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.lastActiveAt).toEqual(bed.clock.now());
    });

    it("announces each end of a reply with the conversation, its file and the last message of the reply", async () => {
      const ended: SessionReplyEndedEvent[] = [];
      bed.events.pipe(ofType(SessionReplyEndedEvent)).subscribe((event) => {
        ended.push(event);
      });
      const conversation = (await sessions.startOf(FIRST)).args[1];
      token = (await sessions.startOf(FIRST)).env.VERDIKT_HOOK_TOKEN ?? "";

      deliver("Stop", {
        session_id: conversation,
        transcript_path: "/home/.claude/projects/x.jsonl",
        last_assistant_message: "Done.\n\n<verdikt-step-done/>",
      });

      await vi.waitFor(() => {
        expect(ended).toEqual([
          new SessionReplyEndedEvent(
            TASK,
            FIRST,
            conversation ?? null,
            "/home/.claude/projects/x.jsonl",
            "Done.\n\n<verdikt-step-done/>",
            null,
          ),
        ]);
      });
    });

    it("announces the end of a reply with the conversation the prompt just moved to", async () => {
      const ended: SessionReplyEndedEvent[] = [];
      bed.events.pipe(ofType(SessionReplyEndedEvent)).subscribe((event) => {
        ended.push(event);
      });

      deliver("UserPromptSubmit", { session_id: MOVED });
      deliver("Stop", { session_id: MOVED });

      await vi.waitFor(() => {
        expect(ended).toEqual([
          new SessionReplyEndedEvent(TASK, FIRST, MOVED, null, null, null),
        ]);
      });
    });

    it("follows the conversation Claude Code moved to, and resumes it", async () => {
      deliver("UserPromptSubmit", { session_id: MOVED });
      await settled("working");

      await vi.waitFor(async () => {
        await sessions.ended(FIRST, CLEAN);
        await sessions.turn(FIRST, "on");
        expect((await sessions.startOf(FIRST)).args.slice(0, 2)).toEqual([
          "--resume",
          MOVED,
        ]);
      });
    });

    it.each([
      { end: "a crash", exit: CRASH, expected: "failed" },
      {
        end: "a signal",
        exit: { code: null, signal: "SIGSEGV", error: null },
        expected: "failed",
      },
      { end: "an exit of its own", exit: CLEAN, expected: "idle" },
      { end: "a terminal Verdikt closed", exit: null, expected: "idle" },
    ] as const)(
      "takes a working session out of working on $end",
      async ({ exit, expected }) => {
        deliver("UserPromptSubmit");
        await settled("working");

        await sessions.ended(FIRST, exit);

        await expect(storedStatusOf()).resolves.toBe(expected);
      },
    );

    it("never fails a session turned off, nor one that announced its end", async () => {
      deliver("UserPromptSubmit");
      await settled("working");
      await sessions.turn(FIRST, "off");
      await sessions.ended(FIRST, CRASH);
      await expect(storedStatusOf()).resolves.toBe("idle");

      await sessions.turn(FIRST, "on");
      token = await startWithHooks();
      deliver("UserPromptSubmit");
      deliver("SessionEnd");
      await settled("idle");
      await sessions.ended(FIRST, CRASH);

      await expect(storedStatusOf()).resolves.toBe("idle");
    });

    it("forgets the token of a claude that ended, and starts a failed session idle", async () => {
      await sessions.ended(FIRST, CRASH);
      expect(receiver.admitted()).toEqual([]);
      await expect(storedStatusOf()).resolves.toBe("failed");

      await sessions.turn(FIRST, "on");
      await startWithHooks();

      await expect(storedStatusOf()).resolves.toBe("idle");
    });

    it("forgets the token of a start that failed", async () => {
      await sessions.ended(FIRST, CLEAN);
      await sessions.turn(FIRST, "on");

      await expect(
        sessions.start({ sessionId: FIRST }, () =>
          Promise.reject(new Error("no pty")),
        ),
      ).rejects.toThrow("no pty");

      expect(receiver.admitted()).toEqual([]);
    });

    it("writes nothing for a claude that ends once the app quits", async () => {
      deliver("UserPromptSubmit");
      await settled("working");
      await sessions.quitting();

      await sessions.ended(FIRST, CRASH);

      await expect(storedStatusOf()).resolves.toBe("working");
      await expect(sessions.startOf(FIRST)).resolves.toHaveProperty(
        "taskId",
        TASK,
      );
    });

    it("keeps unread and failed when the host starts again, and puts working back to idle", async () => {
      await sessions.create(newSession({ id: SECOND }));
      await sessions.ended(FIRST, CRASH);
      deliver("UserPromptSubmit");
      await sessions.turn(FIRST, "on");
      token = await startWithHooks();
      deliver("UserPromptSubmit");
      await settled("working");

      await sessions.onApplicationBootstrap();

      await expect(storedStatusOf()).resolves.toBe("idle");
    });

    it("streams a first batch at once, then each change", async () => {
      const stream = sessions.watchStatuses({});

      await expect(stream.next()).resolves.toEqual({
        done: false,
        value: { changes: [] },
      });
      const next = stream.next();
      deliver("UserPromptSubmit");

      await expect(next).resolves.toEqual({
        done: false,
        value: {
          changes: [
            { sessionId: FIRST, status: "working", markedUnread: false },
          ],
        },
      });
      await stream.return(undefined);
    });

    it("ends the stream when its reader leaves, without waiting for a change", async () => {
      const leaving = new AbortController();
      const stream = sessions.watchStatuses({ signal: leaving.signal });
      await stream.next();

      const next = stream.next();
      leaving.abort();

      await expect(next).resolves.toEqual({ done: true, value: undefined });
    });

    it("gives in its first batch the last status of each session that changed", async () => {
      deliver("UserPromptSubmit");
      deliver("Stop");
      await settled("unread");

      const stream = sessions.watchStatuses({});

      await expect(stream.next()).resolves.toEqual({
        done: false,
        value: {
          changes: [
            { sessionId: FIRST, status: "unread", markedUnread: false },
          ],
        },
      });
      await stream.return(undefined);
    });
  });

  describe("the Claude account of a session", () => {
    let task: FakeChoiceSource;
    let auth: ClaudeAccountFakes["auth"];
    let receiver: FakeHookReceiverAdapter;

    beforeEach(async () => {
      task = choiceSource("task");
      const fakes = claudeAccountFakes([task]);
      auth = fakes.auth;
      await boot(fakes.overrides);
      const found = bed.module.get<symbol, unknown>(HOOK_RECEIVER_PORT, {
        strict: false,
      });
      if (!(found instanceof FakeHookReceiverAdapter)) {
        throw new TypeError("the bed does not run the fake hook receiver");
      }
      receiver = found;
      await sessions.create(newSession());
    });

    async function chosenAccount(loggedIn: boolean): Promise<string> {
      const accounts = bed.module.get(ClaudeAccountService);
      const { id } = await accounts.add({ name: "Work" });
      await accounts.cancelSignIn({ accountId: id });
      auth.answer(join(CLAUDE_ACCOUNT_ROOT, id), {
        kind: "read",
        loggedIn,
        email: null,
        plan: null,
      });
      task.answer({ kind: "added", accountId: id });
      auth.asked.length = 0;
      return id;
    }

    it("starts on Claude Code's own sign-in, with no CLAUDE_CONFIG_DIR and nothing read, when no level chooses", async () => {
      const start = await sessions.startOf(FIRST);

      expect(Object.keys(start.env).toSorted()).toEqual([
        "VERDIKT_HOOK_TOKEN",
        "VERDIKT_HOOK_URL",
      ]);
      expect(task.asked).toEqual([{ sessionId: FIRST, taskId: TASK }]);
      expect(auth.asked).toEqual([]);
    });

    it("gives the folder of the account a level chooses as CLAUDE_CONFIG_DIR", async () => {
      const accountId = await chosenAccount(true);

      const start = await sessions.startOf(FIRST);

      expect(start.env.CLAUDE_CONFIG_DIR).toBe(
        join(CLAUDE_ACCOUNT_ROOT, accountId),
      );
      expect(sessions.environmentNamesOf(FIRST)).toContain("CLAUDE_CONFIG_DIR");
    });

    it("refuses to start on a signed-out account, spawning nothing and leaving no hook token", async () => {
      const accountId = await chosenAccount(false);
      const spawn = vi.fn(() => Promise.resolve(null));

      await expect(
        sessions.start({ sessionId: FIRST }, spawn),
      ).rejects.toMatchObject({
        code: "CLAUDE_ACCOUNT.UNAVAILABLE",
        metadata: { accountId, reason: "signed-out", level: "task" },
      });

      expect(spawn).not.toHaveBeenCalled();
      expect(receiver.admitted()).toEqual([]);
      expect(sessions.accountOf(FIRST)).toBeNull();
    });

    it("knows the account a session runs on once its claude started, until it ends", async () => {
      const accountId = await chosenAccount(true);

      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      expect(sessions.accountOf(FIRST)).toEqual({
        choice: { kind: "added", accountId },
        level: "task",
      });
      await sessions.ended(FIRST, CLEAN);
      expect(sessions.accountOf(FIRST)).toBeNull();
    });

    it("forgets the account of a start whose spawn failed", async () => {
      await chosenAccount(true);

      await expect(
        sessions.start({ sessionId: FIRST }, () =>
          Promise.reject(new Error("no pty")),
        ),
      ).rejects.toThrow("no pty");

      expect(sessions.accountOf(FIRST)).toBeNull();
    });

    it("turns off, once the Claude account is removed, only the sessions running on it", async () => {
      const accountId = await chosenAccount(true);
      await sessions.create(newSession({ id: SECOND }));
      await sessions.create(newSession({ id: THIRD }));
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      await sessions.start({ sessionId: SECOND }, () => Promise.resolve(null));
      task.answer(null);
      await sessions.start({ sessionId: THIRD }, () => Promise.resolve(null));
      const reap = vi.spyOn(bed.module.get(ProcessService), "reapOwner");

      await bed.module.get(ClaudeAccountService).remove({ accountId });

      const found = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(
        Object.fromEntries(found.map((session) => [session.id, session.state])),
      ).toEqual({ [FIRST]: "off", [SECOND]: "off", [THIRD]: "on" });
      expect(reap.mock.calls.map(([owner]) => owner.id).toSorted()).toEqual(
        [FIRST, SECOND].toSorted(),
      );
      expect(sessions.accountOf(THIRD)).toMatchObject({ level: "default" });
    });

    it("resolves the account of the next step of a flow the same way", async () => {
      const accountId = await chosenAccount(true);
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          index: 1,
          prompt: "/implement add a button",
          model: "sonnet",
          effort: "max",
          instruction: "End with the marker.",
        },
      });
      let given: string | null = null;
      await sessions.start({ sessionId: SECOND }, (start) => {
        given = start.env.CLAUDE_CONFIG_DIR ?? null;
        return Promise.resolve(null);
      });

      expect(given).toBe(join(CLAUDE_ACCOUNT_ROOT, accountId));
      expect(task.asked).toContainEqual({ sessionId: SECOND, taskId: TASK });
      expect(sessions.accountOf(SECOND)).toMatchObject({ level: "task" });
    });
  });

  describe("the conversation of a session", () => {
    let receiver: FakeHookReceiverAdapter;
    let store: InMemoryConversationStoreAdapter;
    let token: string;
    let conversation: string;
    let file: string;

    beforeEach(async () => {
      store = new InMemoryConversationStoreAdapter();
      receiver = new FakeHookReceiverAdapter();
      const shell = new FakeShellEnvironmentAdapter();
      shell.launchEnv = {
        PATH: FAKE_GIT.slice(0, -"/git".length),
        HOME: "/home/fake",
      };
      await boot([
        { provide: CONVERSATION_STORE_PORT, useValue: store },
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      ]);
      await sessions.create(newSession());
      conversation = (await sessions.startOf(FIRST)).args[1] ?? "";
      file = `/home/fake/.claude/projects/-work/${conversation}.jsonl`;
      token = await startWithHooks();
    });

    async function reported(event: string): Promise<void> {
      receiver.deliver({
        token,
        event,
        body: { session_id: conversation, transcript_path: file },
      });
      await vi.waitFor(async () => {
        const repository = bed.module.get<symbol, SessionRepositoryPort>(
          SESSION_REPOSITORY,
        );
        expect((await repository.getById(FIRST))?.conversationFile).toBe(file);
      });
    }

    it("puts back the conversation Claude Code cleared, then resumes it", async () => {
      store.write(file, "{}\n");
      await reported("Stop");
      await vi.waitFor(() => {
        expect(store.kept).toEqual([FIRST]);
      });
      store.remove(file);

      const args = await resumed();

      expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(store.read(file)).toBe("{}\n");
    });

    it("refuses a resume it has nothing to put back for, turns the session off and marks it, until a resume goes through", async () => {
      await reported("Stop");

      await expect(resumed()).rejects.toBeInstanceOf(
        SessionConversationNotFoundException,
      );
      expect(await firstListed()).toMatchObject({
        state: "off",
        conversationMissing: true,
      });
      store.write(file, "{}\n");
      await expect(resumed()).resolves.toContain("--resume");
      expect(await firstListed()).toMatchObject({
        state: "on",
        conversationMissing: false,
      });
    });

    it("refuses to turn on a session whose conversation is gone, and leaves it off and marked", async () => {
      await reported("Stop");
      await sessions.ended(FIRST, CLEAN);

      await expect(sessions.turn(FIRST, "on")).rejects.toBeInstanceOf(
        SessionConversationNotFoundException,
      );

      expect(await firstListed()).toMatchObject({
        state: "off",
        conversationMissing: true,
      });
    });

    it("turns a marked session back on once its conversation file is back", async () => {
      await reported("Stop");
      await sessions.ended(FIRST, CLEAN);
      await expect(sessions.turn(FIRST, "on")).rejects.toBeInstanceOf(
        SessionConversationNotFoundException,
      );
      store.write(file, "{}\n");

      await expect(sessions.turn(FIRST, "on")).resolves.toBe(TASK);

      expect(await firstListed()).toMatchObject({
        state: "on",
        conversationMissing: false,
      });
    });

    it("checks nothing for an archived session turned on, and leaves it off", async () => {
      await reported("Stop");
      await sessions.ended(FIRST, CLEAN);
      await archive(FIRST);

      await expect(sessions.turn(FIRST, "on")).resolves.toBe(TASK);

      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      expect((await repository.getById(FIRST))?.state).toBe("off");
      expect(store.putBacks).toEqual([]);
    });

    it("checks nothing when a session that is already on is turned on", async () => {
      await reported("Stop");

      await expect(sessions.turn(FIRST, "on")).resolves.toBe(TASK);

      expect(store.putBacks).toEqual([]);
    });

    it("checks nothing at the first start, nor for a conversation Claude Code never placed", async () => {
      await sessions.startOf(FIRST);

      expect(store.putBacks).toEqual([]);
    });

    it("puts nothing back while a claude of the session runs", async () => {
      await reported("Stop");
      await sessions.ended(FIRST, CLEAN);
      await runClaude(FIRST);
      await sessions.turn(FIRST, "on");

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionAlreadyRunningException,
      );
      expect(store.putBacks).toEqual([]);
    });

    it("copies the conversations it knows when the app quits, and writes no session", async () => {
      store.write(file, "{}\n");
      await reported("UserPromptSubmit");
      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      const before = await repository.getById(FIRST);
      bed.clock.advance(1000);

      await sessions.quitting();
      await sessions.ended(FIRST, CRASH);

      expect(store.kept).toEqual([FIRST]);
      expect(await repository.getById(FIRST)).toEqual(before);
    });
  });

  it("refuses to start a session when Claude Code is not installed", async () => {
    await boot([NO_CLAUDE]);
    await sessions.create(newSession());

    await expect(sessions.startOf(FIRST)).rejects.toMatchObject({
      code: "CLAUDE_CODE.MISSING",
    });
  });
});
