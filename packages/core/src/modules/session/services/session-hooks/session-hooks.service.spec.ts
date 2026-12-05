import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import { ofType } from "@nestjs/cqrs";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { NodeHttpHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { REPLY_FINISH_TIMINGS } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.config";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import {
  type SessionStart,
  SessionService,
} from "@repo/core/modules/session/session.service";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootTaskCreation,
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const ARRIVAL_SETTLES_MS = 50;

describe("SessionHooksService, with the real receiver", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let start: SessionStart;

  async function boot(
    receiver: unknown,
    overrides: { provide: symbol; useValue: unknown }[] = [],
  ): Promise<void> {
    bed = await bootTaskCreation({
      overrides: [
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        ...overrides,
      ],
    });
    sessions = bed.module.get(SessionService);
    await sessions.create({
      id: SESSION,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  }

  function urlOf(event: string): URL {
    const settings = JSON.parse(
      start.args[start.args.indexOf("--settings") + 1] ?? "",
    ) as { hooks: Record<string, { hooks: { url: string }[] }[]> };
    return new URL(settings.hooks[event]?.[0]?.hooks[0]?.url ?? "");
  }

  function headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${start.env.VERDIKT_HOOK_TOKEN ?? ""}`,
    };
  }

  async function post(event: string, body: object = {}): Promise<number> {
    const answer = await fetch(urlOf(event), {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });
    return answer.status;
  }

  async function storedStatus(): Promise<string | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(SESSION))?.status;
  }

  async function storedConversationFile(): Promise<string | null | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(SESSION))?.conversationFile;
  }

  async function recorded(): Promise<object[]> {
    await bed.module.get(SessionEventLogService).beforeApplicationShutdown();
    const events = await bed.module
      .get<symbol, SessionEventRepositoryPort>(SESSION_EVENT_REPOSITORY)
      .findAll();
    return events
      .toSorted((one, other) => one.n - other.n)
      .map(({ event, n, status, conversationId, payload }) => ({
        event,
        n,
        status,
        conversationId,
        payload,
      }));
  }

  async function applied(event: string, body: object): Promise<void> {
    await post(event, body);
    await vi.waitFor(async () => {
      await expect(recorded()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ event })]),
      );
    });
  }

  afterEach(async () => {
    await bed.module.close();
  });

  describe("listening", () => {
    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("changes the stored status on a signed POST", async () => {
      await expect(post("UserPromptSubmit")).resolves.toBe(200);

      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("working");
      });
    });

    it("refuses a report signed with the token of an ended claude", async () => {
      const ended = headers();
      await sessions.ended(SESSION, { code: 0, signal: null, error: null });

      const answer = await fetch(urlOf("UserPromptSubmit"), {
        method: "POST",
        headers: ended,
        body: "{}",
      });

      expect(answer.status).toBe(403);
      await expect(storedStatus()).resolves.toBe("idle");
    });

    it("records a report older than one already applied, without changing the status", async () => {
      const slow = request(urlOf("PreToolUse"), {
        method: "POST",
        headers: headers(),
      });
      const answered = new Promise<void>((resolve) => {
        slow.on("response", (response) => {
          response.resume();
          response.on("end", resolve);
        });
      });
      slow.write('{"tool_name":');
      await sleep(ARRIVAL_SETTLES_MS);
      await post("UserPromptSubmit");
      await post("Stop");
      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("unread");
      });

      slow.end('"Bash","tool_use_id":"a"}');
      await answered;
      await sleep(ARRIVAL_SETTLES_MS);

      await expect(storedStatus()).resolves.toBe("unread");
      await expect(recorded()).resolves.toEqual([
        {
          event: "PreToolUse",
          n: 1,
          status: "unread",
          conversationId: null,
          payload: { tool_name: "Bash", tool_use_id: "a" },
        },
        expect.objectContaining({ event: "UserPromptSubmit", n: 2 }),
        expect.objectContaining({ event: "Stop", n: 3, status: "unread" }),
      ]);
    });

    it("records each report with the status it led to, and the end of the claude", async () => {
      const conversation = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
      await post("UserPromptSubmit", { session_id: conversation });
      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("working");
      });

      await sessions.ended(SESSION, { code: 1, signal: null, error: null });

      await expect(recorded()).resolves.toEqual([
        {
          event: "ProcessExit",
          n: 0,
          status: "failed",
          conversationId: conversation,
          payload: { code: 1, signal: null, error: null },
        },
        {
          event: "UserPromptSubmit",
          n: 1,
          status: "working",
          conversationId: conversation,
          payload: { session_id: conversation },
        },
      ]);
    });

    it("stops admitting reports before the log writes what waits", async () => {
      const receiver = bed.module.get<symbol, NodeHttpHookReceiverAdapter>(
        HOOK_RECEIVER_PORT,
      );
      const closed = vi.spyOn(receiver, "close");
      const flushed = vi.spyOn(
        bed.module.get(SessionEventLogService),
        "beforeApplicationShutdown",
      );

      await bed.module.close();

      expect(closed.mock.invocationCallOrder[0]).toBeLessThan(
        flushed.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it("closes the receiver when the host stops", async () => {
      const url = urlOf("Stop");

      await bed.module.close();
      await boot(new NodeHttpHookReceiverAdapter());

      await expect(
        fetch(url, { method: "POST", headers: headers(), body: "{}" }),
      ).rejects.toThrow("fetch failed");
    });
  });

  describe("the files a session writes", () => {
    const FILE = "/work/platform/docs/rate-limits.md";
    let written: SessionFileWrittenEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      written = [];
      bed.events.pipe(ofType(SessionFileWrittenEvent)).subscribe((event) => {
        written.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it.each(["Write", "Edit", "MultiEdit"])(
      "announces the absolute file a %s wrote, with the task of the start",
      async (tool) => {
        await post("PostToolUse", {
          tool_name: tool,
          tool_use_id: "t1",
          tool_input: { file_path: FILE, content: "# Rate limits" },
        });

        await vi.waitFor(() => {
          expect(written).toEqual([
            new SessionFileWrittenEvent(TASK, SESSION, FILE),
          ]);
        });
      },
    );

    it.each([
      {
        kind: "a Read",
        event: "PostToolUse",
        body: { tool_name: "Read", tool_input: { file_path: FILE } },
      },
      {
        kind: "a NotebookEdit",
        event: "PostToolUse",
        body: {
          tool_name: "NotebookEdit",
          tool_input: { file_path: FILE, notebook_path: FILE },
        },
      },
      {
        kind: "a relative path",
        event: "PostToolUse",
        body: { tool_name: "Write", tool_input: { file_path: "docs/a.md" } },
      },
      {
        kind: "a failed Write",
        event: "PostToolUseFailure",
        body: { tool_name: "Write", tool_input: { file_path: FILE } },
      },
      {
        kind: "a Write about to run",
        event: "PreToolUse",
        body: { tool_name: "Write", tool_input: { file_path: FILE } },
      },
      {
        kind: "a malformed input",
        event: "PostToolUse",
        body: { tool_name: "Write", tool_input: { file_path: 42 } },
      },
      {
        kind: "no input",
        event: "PostToolUse",
        body: { tool_name: "Edit" },
      },
    ])("announces no file for $kind", async ({ event, body }) => {
      await applied(event, body);

      expect(written).toEqual([]);
    });
  });

  async function settled(event: string, body: object): Promise<void> {
    await post(event, body);
    await bed.module
      .get(SessionWriteService)
      .run(SESSION, () => Promise.resolve());
  }

  describe("what a session says to the person", () => {
    const QUIET_MS = 30;
    let finished: SessionReplyFinishedEvent[];
    let needed: SessionInputNeededEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter(), [
        { provide: REPLY_FINISH_TIMINGS, useValue: { quietMs: QUIET_MS } },
      ]);
      finished = [];
      needed = [];
      bed.events.pipe(ofType(SessionReplyFinishedEvent)).subscribe((event) => {
        finished.push(event);
      });
      bed.events.pipe(ofType(SessionInputNeededEvent)).subscribe((event) => {
        needed.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("says a reply finished, with its last message, once the session went quiet after its Stop", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", { last_assistant_message: "Fixed the login." });

      await vi.waitFor(() => {
        expect(finished).toEqual([
          new SessionReplyFinishedEvent(TASK, SESSION, "Fixed the login."),
        ]);
      });
    });

    it("says nothing for a Stop a later hook follows at once", async () => {
      await settled("UserPromptSubmit", {});
      await post("Stop", { last_assistant_message: "Done." });
      await settled("UserPromptSubmit", {});
      await sleep(QUIET_MS * 3);

      expect(finished).toEqual([]);
    });

    it("says nothing when the person stops the reply with Escape, nor for the idle notification after it (claude-code#71652, cmux#1027)", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PostToolUseFailure", {
        tool_name: "Bash",
        is_interrupt: true,
      });
      await settled("Notification", { notification_type: "idle_prompt" });
      await sleep(QUIET_MS * 3);

      expect(finished).toEqual([]);
    });

    it("waits for the later Stop when background tasks still run (claude-code#104047)", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", {
        last_assistant_message: "Started the build.",
        background_tasks: [{ status: "running" }],
      });
      await sleep(QUIET_MS * 3);
      expect(finished).toEqual([]);

      await settled("Stop", { last_assistant_message: "The build passed." });

      await vi.waitFor(() => {
        expect(finished).toEqual([
          new SessionReplyFinishedEvent(TASK, SESSION, "The build passed."),
        ]);
      });
    });

    it("says a session needs the person once, with what it asks, when it enters needs-input", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PermissionRequest", {
        tool_name: "Bash",
        tool_input: { command: "pnpm test" },
      });
      await settled("Notification", {
        notification_type: "permission_prompt",
        message: "Claude needs your permission to use Bash",
      });

      expect(needed).toEqual([
        new SessionInputNeededEvent(
          TASK,
          SESSION,
          "permission",
          "Bash: pnpm test",
        ),
      ]);
    });

    it("says nothing again for the statuses it restores when the app starts and the session resumes", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", { last_assistant_message: "Done." });
      await vi.waitFor(() => {
        expect(finished).toHaveLength(1);
      });
      await settled("PermissionRequest", { tool_name: "Bash" });
      expect(needed).toHaveLength(1);

      await sessions.onApplicationBootstrap();
      await sessions.turn(SESSION, "on");
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
      await settled("Notification", { notification_type: "idle_prompt" });
      await sleep(QUIET_MS * 3);

      expect(finished).toHaveLength(1);
      expect(needed).toHaveLength(1);
    });

    it("says a session asks a question with the question itself", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PreToolUse", {
        tool_name: "AskUserQuestion",
        tool_use_id: "q1",
        tool_input: { questions: [{ question: "Which database?" }] },
      });

      expect(needed).toEqual([
        new SessionInputNeededEvent(TASK, SESSION, "answer", "Which database?"),
      ]);
    });
  });

  describe("following the conversation", () => {
    const conversation = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
    const file = `/home/fake/.claude/projects/-work-repo/${conversation}.jsonl`;
    let store: InMemoryConversationStoreAdapter;

    beforeEach(async () => {
      store = new InMemoryConversationStoreAdapter();
      store.write(file, '{"type":"user"}\n');
      const shell = new FakeShellEnvironmentAdapter();
      shell.launchEnv = {
        PATH: FAKE_GIT.slice(0, -"/git".length),
        HOME: "/home/fake",
      };
      await boot(new NodeHttpHookReceiverAdapter(), [
        { provide: CONVERSATION_STORE_PORT, useValue: store },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      ]);
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("keeps where a fresh report says the conversation is, without copying it yet", async () => {
      await post("UserPromptSubmit", {
        session_id: conversation,
        transcript_path: file,
      });

      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBe(file);
      });
      expect(store.kept).toEqual([]);
    });

    it("copies the conversation when a reply ends", async () => {
      await post("Stop", { session_id: conversation, transcript_path: file });

      await vi.waitFor(() => {
        expect(store.kept).toEqual([SESSION]);
      });
      await expect(storedConversationFile()).resolves.toBe(file);
    });

    it("lets go of the file of a conversation Claude Code moved away from, even when the new file is not accepted", async () => {
      const moved = "9d2c1b0a-1111-4222-8333-444455556666";
      await post("UserPromptSubmit", {
        session_id: conversation,
        transcript_path: file,
      });
      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBe(file);
      });

      await post("UserPromptSubmit", {
        session_id: moved,
        transcript_path: `/tmp/${moved}.jsonl`,
      });

      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBeNull();
      });
    });
  });

  async function report(
    text: string,
    token: string = start.env.VERDIKT_HOOK_TOKEN ?? "",
  ): Promise<{ status: number; message: string }> {
    const answer = await fetch(`${start.env.VERDIKT_HOOK_URL ?? ""}/friction`, {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        authorization: `Bearer ${token}`,
      },
      body: text,
    });
    return { status: answer.status, message: await answer.text() };
  }

  describe("a friction the agent reports", () => {
    let frictions: FrictionReportedEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      frictions = [];
      bed.events.pipe(ofType(FrictionReportedEvent)).subscribe((event) => {
        frictions.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("gives the session the receiver's address beside its token", () => {
      expect(start.env.VERDIKT_HOOK_URL).toMatch(
        /^http:\/\/127\.0\.0\.1:\d+$/u,
      );
      expect(start.env.VERDIKT_HOOK_TOKEN).toEqual(expect.any(String));
    });

    it("publishes the sentence with the task, the session, the model and the Claude Code version the session started with", async () => {
      await expect(
        report("  pnpm test:one ignores the file filter\n"),
      ).resolves.toEqual({
        status: 204,
        message: "",
      });

      expect(frictions.map(({ friction }) => friction)).toEqual([
        {
          taskId: TASK,
          sessionId: SESSION,
          sentence: "pnpm test:one ignores the file filter",
          reportedAt: bed.clock.now(),
          model: "opus",
          claudeCodeVersion: "2.4.1",
        },
      ]);
    });

    it("refuses an empty sentence with a message for the agent, and publishes nothing", async () => {
      await expect(report(" ")).resolves.toEqual({
        status: 400,
        message: "Write the friction in one sentence.",
      });
      expect(frictions).toEqual([]);
    });

    it("refuses the friction of a claude that ended", async () => {
      const token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      await sessions.ended(SESSION, { code: 0, signal: null, error: null });

      await expect(report("slow", token)).resolves.toMatchObject({
        status: 403,
      });
      expect(frictions).toEqual([]);
    });
  });

  it("starts a session without hooks when the receiver cannot listen", async () => {
    const broken = new NodeHttpHookReceiverAdapter();
    vi.spyOn(broken, "listen").mockRejectedValue(new Error("EADDRINUSE"));
    await boot(broken);

    await sessions.start({ sessionId: SESSION }, (given) => {
      start = given;
      return Promise.resolve(null);
    });

    expect(start.args).not.toContain("--settings");
    expect(start.env).toEqual({});
    expect(bed.logger.messages("warn")).toContain(
      "the hook receiver could not listen",
    );
  });
});
