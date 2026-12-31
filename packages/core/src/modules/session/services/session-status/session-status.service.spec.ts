import { setImmediate } from "node:timers/promises";

import type {
  AgentAsk,
  AgentEvent,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type {
  HookFacts,
  SettledStatusReport,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER = "0190a3c2-7b1e-7c00-9000-000000000002";
const NO_FACTS: HookFacts = {
  permissionMode: null,
  conversationId: null,
  conversationFile: null,
  conversationCleared: false,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  asksUser: false,
  waitsForUser: false,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  signInCommand: null,
  promptId: null,
  skillCall: null,
  typedSkills: [],
  switchedModel: null,
  effortLevel: null,
  workflowRunId: null,
  workflowScriptPath: null,
  workflowRunning: false,
};

describe("SessionStatusService", () => {
  let bed: TaskCreationBed;
  let status: SessionStatusService;
  let repository: SessionRepositoryPort;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    status = bed.module.get(SessionStatusService);
    repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    await create(SESSION);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(id: string) {
    return bed.module.get(SessionService).create({
      id,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  }

  function report(
    event: AgentEvent,
    {
      session = SESSION,
      ask = null,
      ...facts
    }: Partial<HookFacts> & { session?: string; ask?: AgentAsk | null } = {},
  ) {
    return bed.module.get(SessionWriteService).run(session, (queued) =>
      status.report(queued, {
        event,
        facts: { ...NO_FACTS, ...facts },
        ask,
      }),
    );
  }

  function settle(id: string, told: SettledStatusReport) {
    return bed.module
      .get(SessionWriteService)
      .run(id, (queued) => status.settled(queued, told));
  }

  it("tells two requests apart, even when both ask the same thing", async () => {
    const asks = (toolUseId: string) =>
      report("permission-asked", {
        toolUseId,
        ask: { ask: "permission", request: "Bash: ls" },
      });
    await report("prompt-submitted");
    expect(status.awaitedAnswersOf(SESSION)).toEqual([]);

    await asks("a");
    const [first] = status.awaitedAnswersOf(SESSION);
    expect(first?.request).toBe("Bash: ls");
    await report("tool-ended", { toolUseId: "a" });
    expect(status.awaitedAnswersOf(SESSION)).toEqual([]);

    await asks("b");
    const [second] = status.awaitedAnswersOf(SESSION);
    expect(second?.request).toBe("Bash: ls");
    expect(second?.id).not.toBe(first?.id);
  });

  it("writes the status only when it changes, never for each tool", async () => {
    const save = vi.spyOn(repository, "save");

    await report("prompt-submitted");
    await report("tool-started", { toolUseId: "a", toolName: "Bash" });
    await report("tool-ended", { toolUseId: "a" });
    await report("tool-started", { toolUseId: "b", toolName: "Read" });

    expect(save).toHaveBeenCalledTimes(1);
  });

  it("pushes a change to the stream before it is written, even when the write fails", async () => {
    const stream = status.watch({});
    await stream.next();
    vi.spyOn(repository, "save").mockRejectedValueOnce(new Error("disk full"));

    const next = stream.next();
    await expect(report("prompt-submitted")).rejects.toThrow("disk full");

    await expect(next).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "working",
            markedUnread: false,
            silent: false,
          },
        ],
      },
    });
    expect(
      status.markedStatusOf(SESSION, { status: "idle", markedUnread: false }),
    ).toEqual({ status: "working", markedUnread: false });
    await stream.return(undefined);
  });

  it("gives the stored status and mark of a session nothing reached", () => {
    expect(
      status.markedStatusOf(SESSION, { status: "failed", markedUnread: true }),
    ).toEqual({ status: "failed", markedUnread: true });
  });

  it("keeps the last change of each session in a batch a slow reader takes", async () => {
    const stream = status.watch({});
    await stream.next();

    await report("prompt-submitted");
    await report("reply-ended");

    await expect(stream.next()).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "unread",
            markedUnread: false,
            silent: false,
          },
        ],
      },
    });
    await stream.return(undefined);
  });

  it("pushes and writes the mark of a working session, whose status stays working", async () => {
    await report("prompt-submitted");
    const stream = status.watch({});
    await stream.next();

    await status.markUnread(SESSION);

    await expect(stream.next()).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "working",
            markedUnread: true,
            silent: false,
          },
        ],
      },
    });
    expect(
      status.markedStatusOf(SESSION, { status: "idle", markedUnread: false }),
    ).toEqual({ status: "working", markedUnread: true });
    const stored = await repository.getById(SESSION);
    expect(stored?.status).toBe("working");
    expect(stored?.markedUnread).toBe(true);
    await stream.return(undefined);
  });

  it("keeps the mark when the reply ends on the viewed session, until the page opens it again", async () => {
    await status.view(SESSION);
    await report("prompt-submitted");
    await status.markUnread(SESSION);

    await report("reply-ended");

    expect(
      status.markedStatusOf(SESSION, {
        status: "working",
        markedUnread: false,
      }),
    ).toEqual({ status: "idle", markedUnread: true });
    expect((await repository.getById(SESSION))?.markedUnread).toBe(true);

    await status.view(SESSION, true);

    expect(
      status.markedStatusOf(SESSION, { status: "unread", markedUnread: true }),
    ).toEqual({ status: "idle", markedUnread: false });
    expect((await repository.getById(SESSION))?.markedUnread).toBe(false);
  });

  it("keeps the mark of a session the page shows again without the user opening it, and still reads its unread status", async () => {
    await report("prompt-submitted");
    await report("reply-ended");
    await status.markUnread(SESSION);

    await status.view(null);
    await status.view(SESSION);

    expect(
      status.markedStatusOf(SESSION, { status: "idle", markedUnread: false }),
    ).toEqual({ status: "idle", markedUnread: true });
    const stored = await repository.getById(SESSION);
    expect(stored?.status).toBe("idle");
    expect(stored?.markedUnread).toBe(true);
  });

  it("writes nothing when a marked session is marked again", async () => {
    await status.markUnread(SESSION);
    const save = vi.spyOn(repository, "save");

    await status.markUnread(SESSION);

    expect(save).not.toHaveBeenCalled();
  });

  it("reads the stored mark of a session before its first change", async () => {
    const stored = await repository.getById(SESSION);
    stored?.markUnread(true, new Date());
    await repository.save(stored ?? []);
    const stream = status.watch({});
    await stream.next();

    await report("prompt-submitted");

    await expect(stream.next()).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "working",
            markedUnread: true,
            silent: false,
          },
        ],
      },
    });
    await stream.return(undefined);
  });

  it("is told the page shows a session it does not have yet, and says nothing", async () => {
    await expect(
      status.view("0190a3c2-7b1e-7c00-9000-00000000000f"),
    ).resolves.toBeUndefined();
  });

  it("sends a watcher only the sessions that changed since its last batch", async () => {
    await create(OTHER);
    const stream = status.watch({});
    await expect(stream.next()).resolves.toEqual({
      done: false,
      value: { changes: [] },
    });
    await report("prompt-submitted");
    await stream.next();

    const next = stream.next();
    const early = await Promise.race([next, setImmediate("nothing yet")]);
    await status.markUnread(OTHER);

    expect(early).toBe("nothing yet");
    await expect(next).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: OTHER,
            status: "idle",
            markedUnread: true,
            silent: false,
          },
        ],
      },
    });
    await stream.return(undefined);
  });

  it("gives a new watcher every session that changed before it came", async () => {
    await report("prompt-submitted");
    const stream = status.watch({});

    await expect(stream.next()).resolves.toEqual({
      done: false,
      value: {
        changes: [
          {
            sessionId: SESSION,
            status: "working",
            markedUnread: false,
            silent: false,
          },
        ],
      },
    });
    await stream.return(undefined);
  });

  it.each([
    { when: "before its first batch", abortsFirst: true },
    { when: "while it waits", abortsFirst: false },
  ])(
    "ends the stream of a watcher that left $when",
    async ({ abortsFirst }) => {
      const watcher = new AbortController();
      if (abortsFirst) {
        watcher.abort();
      }
      const stream = status.watch({ signal: watcher.signal });
      await stream.next();

      const next = stream.next();
      watcher.abort();

      await expect(next).resolves.toEqual({ done: true, value: undefined });
    },
  );

  it("reads a reply told by a status report on the viewed session, and leaves it unread elsewhere", async () => {
    await create(OTHER);
    await status.view(SESSION);
    await report("prompt-submitted");
    await report("prompt-submitted", { session: OTHER });

    await expect(settle(SESSION, "done")).resolves.toBe("idle");
    await expect(settle(OTHER, "done")).resolves.toBe("unread");
  });

  it("leaves nothing unread when a status report says the reply was interrupted", async () => {
    await report("prompt-submitted");

    await expect(settle(SESSION, "idle")).resolves.toBe("idle");
  });

  it("keeps the last activity of a session the user only reads", async () => {
    await report("prompt-submitted");
    await report("reply-ended");
    const before = await repository.getById(SESSION);
    bed.clock.advance(60_000);

    await status.view(SESSION);

    const after = await repository.getById(SESSION);
    expect(after?.status).toBe("idle");
    expect(after?.lastActiveAt).toEqual(before?.lastActiveAt);
  });

  it("says when the read of a session could not be written", async () => {
    await report("prompt-submitted");
    await report("reply-ended");
    vi.spyOn(repository, "save").mockRejectedValueOnce(new Error("disk full"));

    await expect(status.view(SESSION)).rejects.toThrow("disk full");
  });
});
