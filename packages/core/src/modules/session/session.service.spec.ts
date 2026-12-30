import { setTimeout as delay } from "node:timers/promises";

import { ofType } from "@nestjs/cqrs";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { AGENT_PLUGIN_PORT } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import type { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { TRANSCRIPT_PORT } from "@repo/core/modules/session/adapters/transcript/transcript.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { LockedFolders } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { StepOutput } from "@repo/core/modules/session/domain/services/step-output/step-output.domain-service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionProgramEndedEvent } from "@repo/core/modules/session/domain/session/session-program-ended.event";
import { SessionProgramFailedEvent } from "@repo/core/modules/session/domain/session/session-program-failed.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import {
  SessionAlreadyRunningException,
  SessionConversationNotFoundException,
  SessionConversationOutdatedException,
  SessionConversationUnreachableException,
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionOffException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { CONVERSATION_QUEUE_TIMINGS } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.config";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type NewSession,
  SessionService,
  type TaskLock,
  type ConversationBroughtBack,
} from "@repo/core/modules/session/session.service";
import { archiveSession } from "@repo/core/test-utils/archive-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { queriesOn } from "@repo/core/test-utils/query-count";
import {
  bootTaskCreation,
  FAKE_GIT,
  FAKE_CLAUDE,
  fakeProcessesOf,
  NO_CLAUDE,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { firstValueFrom } from "rxjs";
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

  async function broughtBackThenResumed(): Promise<string[]> {
    await sessions.ended(FIRST, CLEAN);
    await sessions.bringConversationBack(FIRST);
    return resumed();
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
        agent: "claude",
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

    it("refuses a session of an agent this app does not have", async () => {
      await expect(
        sessions.create({ ...newSession(), agent: "gone" }),
      ).rejects.toMatchObject({ code: "AGENT.NOT_SET_UP" });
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

    it("counts the sessions of many tasks in one query that reads none of them", async () => {
      await sessions.create(newSession());

      const queries = await queriesOn("session", () =>
        sessions.countsFor([TASK, OTHER_TASK]),
      );

      expect(queries).toEqual([expect.stringContaining("count(*)")]);
      await expect(sessions.countsFor([])).resolves.toEqual(new Map());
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
        laneId: null,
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
        tellsStatus: true,
        noticeIn: expect.any(Function),
        requireIn: expect.any(Function),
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
        seq: 0,
        title: null,
        prompt: "/research add a button",
        agent: "claude",
        model: "haiku",
        effort: "low",
        instruction: null,
        conversation: { kind: "new" },
        environment: {},
      });

      const first = await sessions.startOf(FIRST);
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      const again = await sessions.startOf(FIRST);

      expect(first.args.slice(2, 4)).toEqual(["--model", "haiku"]);
      expect(first.args.slice(-2)).toEqual(["--", "/research add a button"]);
      expect(again.args).not.toContain("--");
      expect((await firstListed())?.title).toBe("/research add a button");
    });

    it("titles a session made for a step by the title the step gives, when its prompt is written for the agent", async () => {
      await sessions.create(newSession({ prompt: "/ship" }), {
        seq: 0,
        title: "workflow ship-deep",
        prompt: "This session runs one step of a Verdikt flow.",
        agent: "claude",
        model: "haiku",
        effort: "low",
        instruction: null,
        conversation: { kind: "new" },
        environment: {},
      });

      expect((await firstListed())?.title).toBe("workflow ship-deep");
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
          seq: 1,
          title: null,
          prompt: "/implement add a button",
          agent: "claude",
          model: "sonnet",
          effort: "max",
          instruction: "End with the marker.",
          conversation: { kind: "new" },
          environment: {},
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

    it("starts the step of a lane in a session that keeps the lane, so it starts in the lane's worktree", async () => {
      await sessions.create(newSession());

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        laneId: "lane-1",
        step: {
          seq: 1,
          title: null,
          prompt: "/implement",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
          agent: "claude",
        },
      });

      await expect(sessions.startOf(SECOND)).resolves.toMatchObject({
        taskId: TASK,
        laneId: "lane-1",
      });
      await expect(sessions.startOf(FIRST)).rejects.toThrow(
        "the session is off",
      );
    });

    it("turns the previous step's session off and hangs up its running claude", async () => {
      await sessions.create(newSession());
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      const { pid } = await runClaude(FIRST);

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/implement",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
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

    it("tells the first step of a flow waiting for its start too", async () => {
      await sessions.create(newSession(), {
        seq: 0,
        title: null,
        prompt: "/implement",
        agent: "claude",
        model: "opus",
        effort: "high",
        instruction: null,
        conversation: { kind: "new" },
        environment: {},
      });

      await expect(sessions.firstStartOf(FIRST)).resolves.toBe("awaited");
    });

    it("tells a step session waiting for its first start, and not once it started", async () => {
      await sessions.create(newSession());
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/implement",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
      });

      await expect(sessions.firstStartOf(SECOND)).resolves.toBe("awaited");
      await sessions.start({ sessionId: SECOND }, () => Promise.resolve(null));
      await expect(sessions.firstStartOf(SECOND)).resolves.toBe("none");
    });

    it("starts a step that reuses the conversation of the session before it by resuming that conversation", async () => {
      await sessions.create(newSession());
      const conversation = (await sessions.startOf(FIRST)).args[1];
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "reuse", sessionId: FIRST },
          environment: {},
        },
      });

      const step = await sessions.startOf(SECOND);
      expect(step.args.slice(0, 2)).toEqual(["--resume", conversation]);
      expect(step.args.slice(-2)).toEqual(["--", "/review"]);
    });

    it("refuses to start a step that reuses a conversation while the session before it still runs it", async () => {
      await sessions.create(newSession());
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "reuse", sessionId: FIRST },
          environment: {},
        },
      });
      await sessions.turn(FIRST, "on");
      await runClaude(FIRST);

      await expect(sessions.startOf(SECOND)).rejects.toBeInstanceOf(
        SessionAlreadyRunningException,
      );
    });

    it("refuses the start of the session before a reusing step while that step's claude runs the conversation", async () => {
      await sessions.create(newSession());
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "reuse", sessionId: FIRST },
          environment: {},
        },
      });
      await runClaude(SECOND);
      await sessions.turn(FIRST, "on");

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionAlreadyRunningException,
      );
    });

    describe("when two sessions share a conversation", () => {
      const IDLE_MS = 150;
      const start = vi.fn(() => Promise.resolve("started"));
      const step = { sessionId: SECOND, runId: "run" };
      let token = "";

      beforeEach(async () => {
        await bed.module.close();
        await boot([
          {
            provide: CONVERSATION_QUEUE_TIMINGS,
            useValue: { idleMs: IDLE_MS },
          },
        ]);
        start.mockClear();
        await sessions.create(newSession());
        await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));
        await sessions.startStep(FIRST, {
          sessionId: SECOND,
          step: {
            seq: 1,
            title: null,
            prompt: "/review",
            agent: "claude",
            model: "opus",
            effort: "high",
            instruction: null,
            conversation: { kind: "reuse", sessionId: FIRST },
            environment: {},
          },
        });
        await sessions.turn(FIRST, "on");
        await sessions.start({ sessionId: FIRST }, ({ env }) => {
          token = env.VERDIKT_HOOK_TOKEN ?? "";
          return runClaude(FIRST);
        });
      });

      async function firstTurns(event: string, status: string): Promise<void> {
        const receiver = bed.module.get<symbol, FakeHookReceiverAdapter>(
          HOOK_RECEIVER_PORT,
          { strict: false },
        );
        receiver.deliver({ token, event, body: {} });
        await settled(status);
      }

      async function stillWaits(ms = 30): Promise<void> {
        await new Promise((resolve) => {
          setTimeout(resolve, ms);
        });
        expect(start).not.toHaveBeenCalled();
      }

      it("keeps a step waiting as long as the claude of the first works, and starts it once that claude is gone", async () => {
        await firstTurns("UserPromptSubmit", "working");
        const starting = sessions.start(step, start);
        await stillWaits(IDLE_MS * 2);

        await sessions.turn(FIRST, "off");

        await expect(starting).resolves.toBe("started");
      });

      it("refuses a step once the claude of the first stayed idle too long", async () => {
        await firstTurns("UserPromptSubmit", "working");
        const refused = sessions
          .start(step, start)
          .catch((error: unknown) => error);
        await stillWaits(IDLE_MS * 2);

        await firstTurns("Stop", "unread");

        await expect(refused).resolves.toBeInstanceOf(
          SessionAlreadyRunningException,
        );
        expect(start).not.toHaveBeenCalled();
      });

      it("refuses at once a start that is no step's, even behind a step that waits", async () => {
        await firstTurns("UserPromptSubmit", "working");
        const starting = sessions.start(step, start);
        await stillWaits();

        await expect(
          sessions.start({ sessionId: SECOND }, start),
        ).rejects.toBeInstanceOf(SessionAlreadyRunningException);

        await sessions.turn(FIRST, "off");
        await expect(starting).resolves.toBe("started");
      });

      it("keeps a start that is no step's waiting while the claude of the first closes", async () => {
        const gate = Promise.withResolvers<void>();
        const reap = processes.reapOwner.bind(processes);
        vi.spyOn(processes, "reapOwner").mockImplementationOnce(
          async (owner) => {
            await gate.promise;
            return reap(owner);
          },
        );
        const closing = sessions.turn(FIRST, "off");
        await vi.waitFor(() => {
          expect(processes.reapOwner).toHaveBeenCalled();
        });
        const starting = sessions.start({ sessionId: SECOND }, start);
        await stillWaits();

        gate.resolve();

        await expect(starting).resolves.toBe("started");
        await closing;
      });

      it("lets go of the wait of a session turned off", async () => {
        await firstTurns("UserPromptSubmit", "working");
        const starting = sessions.start(step, start);
        const refused = starting.catch((error: unknown) => error);
        await stillWaits();

        await sessions.turn(SECOND, "off");

        await expect(refused).resolves.toMatchObject({ code: "SESSION.OFF" });
        expect(start).not.toHaveBeenCalled();
      });

      it("lets go of the wait of a start given up, and of one behind it", async () => {
        await firstTurns("UserPromptSubmit", "working");
        const [head, behind] = [new AbortController(), new AbortController()];
        const givenUp = new Error("given up");
        const starts = [head, behind].map(({ signal }) =>
          expect(sessions.start({ ...step, signal }, start)).rejects.toBe(
            givenUp,
          ),
        );
        await stillWaits();

        behind.abort(givenUp);
        await starts[1];
        head.abort(givenUp);
        await starts[0];

        await sessions.turn(FIRST, "off");
        await stillWaits();
      });
    });

    it("tells the end of a step session turned off before its first start, and of no other", async () => {
      const ended: SessionEndedEvent[] = [];
      bed.events.pipe(ofType(SessionEndedEvent)).subscribe((event) => {
        ended.push(event);
      });
      await sessions.create(newSession());
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/implement",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
      });

      await sessions.turn(SECOND, "off");
      await sessions.turn(SECOND, "off");

      expect(ended).toEqual([new SessionEndedEvent(TASK, SECOND, null)]);
    });

    it("tells a program that failed while it worked, and neither one at rest nor one turned off", async () => {
      const failed: SessionProgramFailedEvent[] = [];
      bed.events.pipe(ofType(SessionProgramFailedEvent)).subscribe((event) => {
        failed.push(event);
      });
      await sessions.create(newSession());
      const status = vi.spyOn(bed.module.get(SessionStatusService), "current");

      status.mockResolvedValue("working");
      await sessions.ended(FIRST, CLEAN);
      await sessions.ended(FIRST, null);
      status.mockResolvedValue("idle");
      await sessions.ended(FIRST, CRASH);
      expect(failed).toEqual([]);

      status.mockResolvedValue("working");
      await sessions.ended(FIRST, CRASH);

      expect(failed).toMatchObject([
        { props: { taskId: TASK, sessionId: FIRST, exit: CRASH } },
      ]);
    });

    it("tells that the program of a session ended, even once another one took it over", async () => {
      const ended: SessionProgramEndedEvent[] = [];
      bed.events.pipe(ofType(SessionProgramEndedEvent)).subscribe((event) => {
        ended.push(event);
      });
      await sessions.create(newSession());
      vi.spyOn(bed.module.get(ProcessService), "isOwnerLive").mockReturnValue(
        true,
      );

      await sessions.ended(FIRST, { code: 0, signal: null, error: null });

      expect(ended).toEqual([new SessionProgramEndedEvent(FIRST)]);
    });

    it("starts a step that forks the conversation of the session before it under a conversation of its own", async () => {
      await sessions.create(newSession());
      const conversation = (await sessions.startOf(FIRST)).args[1];
      await sessions.start({ sessionId: FIRST }, () => Promise.resolve(null));

      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "opus",
          effort: "high",
          instruction: null,
          conversation: { kind: "fork", sessionId: FIRST },
          environment: {},
        },
      });

      const step = await sessions.startOf(SECOND);
      expect(step.args.slice(0, 4)).toEqual([
        "--resume",
        conversation,
        "--fork-session",
        "--session-id",
      ]);
      expect(step.args[4]).toMatch(UUID_V4);
      expect(step.args[4]).not.toBe(conversation);
    });

    it("refuses a step that reuses the conversation of a session of another task", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: THIRD, taskId: OTHER_TASK }));

      await expect(
        sessions.startStep(FIRST, {
          sessionId: SECOND,
          step: {
            seq: 1,
            title: null,
            prompt: "/review",
            agent: "claude",
            model: "opus",
            effort: "high",
            instruction: null,
            conversation: { kind: "reuse", sessionId: THIRD },
            environment: {},
          },
        }),
      ).rejects.toThrow("the conversation a step goes on from");
      await expect(sessions.titleOf(SECOND)).resolves.toBeNull();
    });

    it("refuses a step that reuses the conversation of a session that is gone, as a conversation not found", async () => {
      await sessions.create(newSession());

      await expect(
        sessions.startStep(FIRST, {
          sessionId: SECOND,
          step: {
            seq: 1,
            title: null,
            prompt: "/review",
            agent: "claude",
            model: "opus",
            effort: "high",
            instruction: null,
            conversation: { kind: "reuse", sessionId: THIRD },
            environment: {},
          },
        }),
      ).rejects.toBeInstanceOf(SessionConversationNotFoundException);
      await expect(sessions.titleOf(SECOND)).resolves.toBeNull();
    });

    it("creates no step session for a session that does not exist", async () => {
      await expect(
        sessions.startStep(FIRST, {
          sessionId: SECOND,
          step: {
            seq: 1,
            title: null,
            prompt: "/implement",
            agent: "claude",
            model: "opus",
            effort: "high",
            instruction: null,
            conversation: { kind: "new" },
            environment: {},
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

    it("keeps no session of a picked-up task whose member archived it while the session was created", async () => {
      const lockOf = vi
        .fn<LockedFolders["lockOf"]>()
        .mockResolvedValue({ kind: "refused", reason: "archived" })
        .mockResolvedValueOnce({ kind: "none" });
      sessions.lockWith({ lockOf });

      await expect(sessions.create(newSession())).rejects.toBeInstanceOf(
        SessionMemberTaskGoneException,
      );

      await expect(firstListed()).resolves.toBeUndefined();
    });

    it("turns the sessions of a task off while one it found is refused and dropped", async () => {
      const refusal = Promise.withResolvers<TaskLock>();
      const lockOf = vi
        .fn<LockedFolders["lockOf"]>()
        .mockResolvedValueOnce({ kind: "none" })
        .mockReturnValueOnce(refusal.promise);
      sessions.lockWith({ lockOf });
      const rows = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
        { strict: false },
      );
      const created = sessions.create(newSession());
      await vi.waitFor(() => {
        expect(lockOf).toHaveBeenCalledTimes(2);
      });
      const findByTasks = rows.findByTasks.bind(rows);
      vi.spyOn(rows, "findByTasks").mockImplementationOnce(async (ids) => {
        const found = await findByTasks(ids);
        expect(found).toHaveLength(1);
        refusal.resolve({ kind: "refused", reason: "put-down" });
        await Promise.allSettled([created]);
        return found;
      });

      await expect(sessions.turnOffAll(TASK)).resolves.toBeUndefined();
      await expect(created).rejects.toBeInstanceOf(SessionTaskPutDownException);

      await expect(firstListed()).resolves.toBeUndefined();
    });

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

      await expect(sessions.turn(FIRST, "off")).resolves.toEqual({
        taskId: TASK,
        gone: true,
      });

      expect(port.signals[0]).toEqual({
        target: { pgid: pid },
        signal: "SIGHUP",
      });
      expect(processes.isOwnerLive({ kind: "session", id: FIRST })).toBe(false);
      const [listed] = (await sessions.forTasks([TASK])).get(TASK) ?? [];
      expect(listed?.state).toBe("off");
    });

    it("says a session is live while its claude runs, and not once it is turned off", async () => {
      await sessions.create(newSession());
      await sessions.create(newSession({ id: SECOND }));
      await runClaude(FIRST);

      expect(sessions.isLive(FIRST)).toBe(true);
      expect(sessions.isLive(SECOND)).toBe(false);

      await sessions.turn(FIRST, "off");

      expect(sessions.isLive(FIRST)).toBe(false);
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
      let ending = Promise.resolve();

      await sessions.start({ sessionId: FIRST }, () => {
        ending = sessions.ended(FIRST, CLEAN);
        return Promise.resolve(null);
      });
      await ending;

      await expect(sessions.startOf(FIRST)).rejects.toBeInstanceOf(
        SessionOffException,
      );
      await sessions.turn(FIRST, "on");
      expect((await sessions.startOf(FIRST)).args[0]).toBe("--resume");
    });

    it("logs the status its end led to, when the failure before it could not be saved", async () => {
      await sessions.create(newSession());
      vi.spyOn(
        bed.module.get(SessionStatusService),
        "exited",
      ).mockResolvedValueOnce("failed");
      const recorded = vi.spyOn(
        bed.module.get(SessionEventLogService),
        "recordExit",
      );

      await sessions.ended(FIRST, CLEAN);

      expect(recorded).toHaveBeenCalledWith(
        expect.objectContaining({ id: FIRST }),
        expect.objectContaining({ exit: CLEAN, status: "failed" }),
      );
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

  describe("with the app's executable known", () => {
    const EXECUTABLE = "/Applications/Verdikt.app/Contents/MacOS/Verdikt";

    it("hands Claude Code the agent plugin alone, so the agent can run verdikt", async () => {
      bed = await bootTaskCreation({
        env: { VERDIKT_AGENT_COMMAND_EXECUTABLE: EXECUTABLE },
      });
      sessions = bed.module.get(SessionService);
      await sessions.create(newSession());

      const { args } = await sessions.startOf(FIRST);

      const dirs = args.flatMap((arg, index) =>
        arg === "--plugin-dir" ? [args[index + 1]] : [],
      );
      expect(dirs).toEqual([expect.stringMatching(/agent-plugin$/)]);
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

  it("hands Claude Code no plugin when the app named no executable", async () => {
    await boot();
    await sessions.create(newSession());

    const { args } = await sessions.startOf(FIRST);

    expect(args).not.toContain("--plugin-dir");
  });

  describe("a command channel", () => {
    let receiver: FakeHookReceiverAdapter;
    let outputs: StepOutput[];

    beforeEach(async () => {
      receiver = new FakeHookReceiverAdapter();
      outputs = [];
      bed = await bootTaskCreation({
        env: {
          VERDIKT_AGENT_COMMAND_EXECUTABLE:
            "/Applications/Verdikt.app/Contents/MacOS/Verdikt",
        },
        overrides: [{ provide: HOOK_RECEIVER_PORT, useValue: receiver }],
      });
      sessions = bed.module.get(SessionService);
    });

    it("gives a script the command, the receiver and a token of its own, which records its outputs", async () => {
      const channel = await sessions.commandChannel({
        step: null,
        declared: null,
        onAnswer: null,
        onTool: null,
        onOutput: (output) => {
          outputs.push(output);
        },
      });
      const token = channel.env.VERDIKT_HOOK_TOKEN ?? "";

      expect(channel.env).toEqual({
        VERDIKT_COMMAND: expect.stringMatching(/agent-plugin\/.+/u),
        VERDIKT_HOOK_URL: "http://127.0.0.1:1",
        VERDIKT_HOOK_TOKEN: expect.stringMatching(/^[\w-]{43}$/u),
      });
      expect(receiver.deliverOutput({ token, text: "pr_url=x" })).toEqual({
        accepted: true,
        refusal: null,
      });
      expect(outputs).toEqual([{ key: "pr_url", value: "x" }]);
    });

    async function opened(): Promise<(text: string) => unknown> {
      const channel = await sessions.commandChannel({
        step: null,
        declared: null,
        onAnswer: null,
        onTool: null,
        onOutput: (output) => {
          outputs.push(output);
        },
      });
      const token = channel.env.VERDIKT_HOOK_TOKEN ?? "";
      return (text) => receiver.deliverOutput({ token, text });
    }

    it("keeps each value whole, an empty one included", async () => {
      const posted = await opened();

      posted("pr_url=https://example.test/pr/1?a=b");
      posted("pr_url=");

      expect(outputs).toEqual([
        { key: "pr_url", value: "https://example.test/pr/1?a=b" },
        { key: "pr_url", value: "" },
      ]);
    });

    it("refuses a line that is not key=value or whose key is not a name", async () => {
      const posted = await opened();

      for (const text of [
        "no equals",
        "=value",
        "1st=a",
        "a-b=c",
        `${"k".repeat(65)}=v`,
      ]) {
        expect(posted(text)).toEqual({
          accepted: false,
          refusal:
            "Write an output as key=value, its key made of letters, digits and _, not starting with a digit, 64 characters at most.",
          reason: "invalid",
        });
      }
      expect(posted(`${"k".repeat(64)}=v`)).toEqual({
        accepted: true,
        refusal: null,
      });
      expect(outputs).toHaveLength(1);
    });

    it("takes a value of 64 KiB and refuses a larger one", async () => {
      const posted = await opened();

      expect(posted(`big=${"é".repeat(32_768)}`)).toEqual({
        accepted: true,
        refusal: null,
      });
      expect(posted(`big=${"é".repeat(32_768)}x`)).toEqual({
        accepted: false,
        refusal: "An output value holds 64 KiB at most.",
        reason: "too-large",
      });
      expect(outputs).toHaveLength(1);
    });

    it("takes 100 keys, rewrites any of them, the last write winning, and refuses a 101st", async () => {
      const posted = await opened();

      for (let index = 0; index < 100; index += 1) {
        posted(`key_${String(index)}=v`);
      }

      expect(posted("key_101=v")).toEqual({
        accepted: false,
        refusal: "A step records 100 outputs at most.",
        reason: "too-many",
      });
      expect(posted("key_0=last")).toEqual({ accepted: true, refusal: null });
      expect(outputs).toHaveLength(101);
      expect(outputs.at(-1)).toEqual({ key: "key_0", value: "last" });
    });

    it("refuses a key its step does not declare, naming the ones it does", async () => {
      const channel = await sessions.commandChannel({
        step: null,
        declared: ["pr_url", "summary"],
        onAnswer: null,
        onTool: null,
        onOutput: (output) => {
          outputs.push(output);
        },
      });
      const token = channel.env.VERDIKT_HOOK_TOKEN ?? "";

      expect(receiver.deliverOutput({ token, text: "branch=main" })).toEqual({
        accepted: false,
        refusal:
          'This step declares no output "branch": it declares pr_url, summary.',
        reason: "undeclared",
      });
      expect(receiver.deliverOutput({ token, text: "pr_url=x" })).toEqual({
        accepted: true,
        refusal: null,
      });
      expect(outputs).toEqual([{ key: "pr_url", value: "x" }]);
    });

    it("records the outputs of a step's session where the flow keeps them, refusing a session that runs no step", async () => {
      const recorded: { sessionId: string; output: StepOutput }[] = [];
      sessions.answerHooksWith({
        outputs: {
          keysOf: (sessionId) =>
            Promise.resolve(
              sessionId === SECOND
                ? {
                    labels: new Map(),
                    declared: ["pr_url"],
                    recorded: recorded.map(({ output }) => output.key),
                  }
                : null,
            ),
          record: (sessionId, output) => {
            recorded.push({ sessionId, output });
            return Promise.resolve();
          },
        },
      });
      const tokens = new Map<string, string>();
      const started = (sessionId: string): Promise<unknown> =>
        sessions.start({ sessionId }, (start) => {
          tokens.set(sessionId, start.env.VERDIKT_HOOK_TOKEN ?? "");
          return Promise.resolve(null);
        });
      await sessions.create(newSession());
      await started(FIRST);
      await sessions.startStep(FIRST, {
        sessionId: SECOND,
        step: {
          seq: 1,
          title: null,
          prompt: "/implement add a button",
          agent: "claude",
          model: "sonnet",
          effort: "max",
          instruction: "End with the marker.",
          conversation: { kind: "new" },
          environment: {},
        },
      });
      await started(SECOND);

      await expect(
        receiver.deliverSessionOutput({
          token: tokens.get(SECOND) ?? "",
          text: "pr_url=https://example.test/pr/1",
        }),
      ).resolves.toEqual({ accepted: true, refusal: null });
      await expect(
        receiver.deliverSessionOutput({
          token: tokens.get(SECOND) ?? "",
          text: "branch=main",
        }),
      ).resolves.toEqual({
        accepted: false,
        refusal: 'This step declares no output "branch": it declares pr_url.',
        reason: "undeclared",
      });
      expect(recorded).toEqual([
        {
          sessionId: SECOND,
          output: { key: "pr_url", value: "https://example.test/pr/1" },
        },
      ]);
    });

    it("refuses the output of a session that runs no step of a flow", async () => {
      let token = "";
      await sessions.create(newSession());
      await sessions.start({ sessionId: FIRST }, (start) => {
        token = start.env.VERDIKT_HOOK_TOKEN ?? "";
        return Promise.resolve(null);
      });

      await expect(
        receiver.deliverSessionOutput({ token, text: "pr_url=x" }),
      ).resolves.toEqual({
        accepted: false,
        refusal:
          "Only a step of a flow records outputs: this session runs none.",
        reason: "undeclared",
      });
    });

    it("counts the keys of each channel on its own", async () => {
      const first = await opened();
      const second = await opened();

      for (let index = 0; index < 100; index += 1) {
        first(`key_${String(index)}=v`);
      }

      expect(second("key_101=v")).toEqual({ accepted: true, refusal: null });
    });

    it("revokes its token once closed", async () => {
      const channel = await sessions.commandChannel({
        step: null,
        declared: null,
        onAnswer: null,
        onTool: null,
        onOutput: (output) => {
          outputs.push(output);
        },
      });
      const token = channel.env.VERDIKT_HOOK_TOKEN ?? "";

      channel.close();

      expect(receiver.admitted()).not.toContain(token);
      expect(receiver.deliverOutput({ token, text: "a=b" })).toBe(
        "unknown token",
      );
      expect(outputs).toEqual([]);
    });

    it("gives the command alone, and logs it, when the receiver cannot listen", async () => {
      receiver.listen = () => Promise.reject(new Error("no port left"));

      const channel = await sessions.commandChannel({
        step: null,
        declared: null,
        onAnswer: null,
        onTool: null,
        onOutput: () => undefined,
      });

      expect(Object.keys(channel.env)).toEqual(["VERDIKT_COMMAND"]);
      expect(bed.logger.messages("warn")).toContain(
        "the hook receiver could not listen",
      );
      channel.close();
    });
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

    it("closes the claude of a session only once its last reply is in the conversation", async () => {
      const file = "/home/.claude/projects/x.jsonl";
      const transcript = bed.module.get<symbol, InMemoryTranscriptAdapter>(
        TRANSCRIPT_PORT,
      );
      transcript.append(
        file,
        `${JSON.stringify({ type: "user", message: { content: "Go." } })}\n`,
      );
      const { args } = await sessions.startOf(FIRST);
      token = (await sessions.startOf(FIRST)).env.VERDIKT_HOOK_TOKEN ?? "";
      await runClaude(FIRST);
      const ended = firstValueFrom(
        bed.events.pipe(ofType(SessionReplyEndedEvent)),
      );
      deliver("Stop", {
        session_id: args[1],
        transcript_path: file,
        last_assistant_message: "All done.",
      });
      await ended;

      const closed = sessions.turn(FIRST, "off").then(() => "closed");
      await expect(Promise.race([closed, delay(150, "open")])).resolves.toBe(
        "open",
      );
      transcript.append(
        file,
        `${JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "All done." }] } })}\n`,
      );

      await expect(closed).resolves.toBe("closed");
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

    it("forgets the environment names of a claude that ended, and of a start that failed", async () => {
      const names = [sessions.environmentNamesOf(FIRST)];
      await sessions.ended(FIRST, CLEAN);
      names.push(sessions.environmentNamesOf(FIRST));
      await sessions.turn(FIRST, "on");
      await expect(
        sessions.start({ sessionId: FIRST }, () =>
          Promise.reject(new Error("no pty")),
        ),
      ).rejects.toThrow("no pty");
      names.push(sessions.environmentNamesOf(FIRST));

      expect(
        names.map((given) => given.includes("VERDIKT_HOOK_TOKEN")),
      ).toEqual([true, false, false]);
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

    it("keeps the end of each claude the app quits in the events", async () => {
      deliver("UserPromptSubmit");
      await settled("working");
      await sessions.quitting();

      expect(
        bed.module
          .get(SessionEventLogService)
          .waitingOf([FIRST])
          .map(({ event }) => event),
      ).toEqual(["UserPromptSubmit", "ProcessExit"]);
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
            {
              sessionId: FIRST,
              status: "working",
              markedUnread: false,
              silent: false,
            },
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
            {
              sessionId: FIRST,
              status: "unread",
              markedUnread: false,
              silent: false,
            },
          ],
        },
      });
      await stream.return(undefined);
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

    describe("that only a server still has", () => {
      const DOWNLOAD = "/downloads/copy.jsonl";
      const asked: { taskId: string; sessionId: string }[] = [];
      let answer: ConversationBroughtBack | Error;

      beforeEach(async () => {
        asked.length = 0;
        answer = "put-back";
        store.write(DOWNLOAD, "from the server\n");
        sessions.showDownloadsOf({
          fileOf: () => Promise.resolve(null),
          bringBack: async (session, putBack) => {
            asked.push(session);
            if (answer instanceof Error) throw answer;
            if (answer === "put-back") await putBack(DOWNLOAD);
            return answer;
          },
        });
        await reported("Stop");
      });

      it("puts it back, then resumes it", async () => {
        const args = await broughtBackThenResumed();

        expect(args.slice(0, 2)).toEqual(["--resume", conversation]);
        expect(store.read(file)).toBe("from the server\n");
        expect(asked).toEqual([{ taskId: TASK, sessionId: FIRST }]);
        expect(await firstListed()).toMatchObject({
          state: "on",
          conversationMissing: false,
        });
      });

      it("asks no server for a conversation that is here, or for a session that is on", async () => {
        store.write(file, "said here\n");
        await sessions.bringConversationBack(FIRST);
        await broughtBackThenResumed();
        await vi.waitFor(() => {
          expect(store.kept).toContain(FIRST);
        });
        store.remove(file);
        await sessions.bringConversationBack(FIRST);
        await broughtBackThenResumed();

        expect(store.read(file)).toBe("said here\n");
        expect(asked).toEqual([]);
      });

      it.each([
        ["unreachable" as const, SessionConversationUnreachableException],
        ["outdated" as const, SessionConversationOutdatedException],
        [new Error("the disk is full"), Error],
      ])(
        "refuses the resume without calling the conversation lost when it cannot come now, and goes on once it can (%s)",
        async (cause, refusal) => {
          answer = cause;
          await sessions.ended(FIRST, CLEAN);

          await expect(
            sessions.bringConversationBack(FIRST),
          ).rejects.toBeInstanceOf(refusal);
          expect(await firstListed()).toMatchObject({
            state: "off",
            conversationMissing: false,
          });

          answer = "put-back";
          await expect(broughtBackThenResumed()).resolves.toContain("--resume");
        },
      );

      it("no longer calls lost a conversation the server may have once it is out of reach", async () => {
        answer = "gone";
        await expect(broughtBackThenResumed()).rejects.toBeInstanceOf(
          SessionConversationNotFoundException,
        );
        answer = "unreachable";
        await expect(
          sessions.bringConversationBack(FIRST),
        ).rejects.toBeInstanceOf(SessionConversationUnreachableException);

        expect(await firstListed()).toMatchObject({
          conversationMissing: false,
        });
      });

      it("does not call it lost for having looked whether it can go on", async () => {
        await sessions.ended(FIRST, CLEAN);

        await expect(sessions.canContinue(FIRST)).resolves.toBe(false);

        expect(await firstListed()).toMatchObject({
          conversationMissing: false,
        });
      });

      it("brings it back once for two resumes at the same time", async () => {
        await sessions.ended(FIRST, CLEAN);

        await Promise.all([
          sessions.bringConversationBack(FIRST),
          sessions.bringConversationBack(FIRST),
        ]);

        expect(asked).toHaveLength(1);
      });

      it("says the conversation is lost when the server has none either", async () => {
        answer = "gone";

        await expect(broughtBackThenResumed()).rejects.toBeInstanceOf(
          SessionConversationNotFoundException,
        );
        expect(await firstListed()).toMatchObject({
          state: "off",
          conversationMissing: true,
        });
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

      await expect(sessions.turn(FIRST, "on")).resolves.toEqual({
        taskId: TASK,
        gone: false,
      });

      expect(await firstListed()).toMatchObject({
        state: "on",
        conversationMissing: false,
      });
    });

    it("checks nothing for an archived session turned on, and leaves it off", async () => {
      await reported("Stop");
      await sessions.ended(FIRST, CLEAN);
      await archive(FIRST);

      await expect(sessions.turn(FIRST, "on")).resolves.toEqual({
        taskId: TASK,
        gone: false,
      });

      const repository = bed.module.get<symbol, SessionRepositoryPort>(
        SESSION_REPOSITORY,
      );
      expect((await repository.getById(FIRST))?.state).toBe("off");
      expect(store.putBacks).toEqual([]);
    });

    it("checks nothing when a session that is already on is turned on", async () => {
      await reported("Stop");

      await expect(sessions.turn(FIRST, "on")).resolves.toEqual({
        taskId: TASK,
        gone: false,
      });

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
      code: "AGENT.MISSING",
    });
  });
});
