import { setTimeout as sleep } from "node:timers/promises";

import { EventBus } from "@nestjs/cqrs";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import {
  HOOK_RECEIVER_PORT,
  type HookHandlers,
  type OnHookReport,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { STATUS_REPORT_TIMINGS } from "@repo/core/modules/session/services/session-status-report/session-status-report.config";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const INTERRUPTED_MS = 60;
const REPLIED_MS = 180;
const BOTH_WINDOWS_PASSED_MS = 320;

class LateHookReceiver extends FakeHookReceiverAdapter {
  public report: OnHookReport = () => undefined;

  public override listen(handlers: HookHandlers): Promise<string> {
    this.report = handlers.onReport;
    return super.listen(handlers);
  }
}

describe("SessionStatusReportService", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let receiver: LateHookReceiver;
  let token: string;

  beforeEach(async () => {
    receiver = new LateHookReceiver();
    bed = await bootTaskCreation({
      overrides: [
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        {
          provide: STATUS_REPORT_TIMINGS,
          useValue: { interruptedMs: INTERRUPTED_MS, repliedMs: REPLIED_MS },
        },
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
    await sessions.start({ sessionId: SESSION }, (start) => {
      token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function status(): Promise<string | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(SESSION))?.status;
  }

  function applied(): Promise<void> {
    return bed.module
      .get(SessionWriteService)
      .run(SESSION, () => Promise.resolve());
  }

  async function hook(event: string, body: object = {}): Promise<void> {
    receiver.deliver({ token, event, body });
    await applied();
  }

  async function working(): Promise<void> {
    await hook("UserPromptSubmit");
    await expect(status()).resolves.toBe("working");
  }

  async function statusOnceSettled(): Promise<string | undefined> {
    await sleep(BOTH_WINDOWS_PASSED_MS);
    await applied();
    return status();
  }

  it("ends a working reply at idle once claude reports idle and nothing follows", async () => {
    await working();

    sessions.reported(SESSION, "idle");

    await expect(status()).resolves.toBe("working");
    await vi.waitFor(async () => {
      await expect(status()).resolves.toBe("idle");
    });
  });

  it("ends a reply that needed input at idle once claude reports idle", async () => {
    await working();
    await hook("PermissionRequest", { tool_name: "Bash" });
    await expect(status()).resolves.toBe("needs-input");

    sessions.reported(SESSION, "idle");

    await vi.waitFor(async () => {
      await expect(status()).resolves.toBe("idle");
    });
  });

  it("ends the reply though a report older than one already applied, late on its way, says a prompt was submitted", async () => {
    await working();
    await hook("PostToolUse", { tool_use_id: "a" });

    sessions.reported(SESSION, "idle");
    receiver.report({
      token,
      n: 1,
      event: "UserPromptSubmit",
      body: {},
      bytes: 2,
    });

    await expect(statusOnceSettled()).resolves.toBe("idle");
  });

  it.each(["UserPromptSubmit", "PreToolUse", "PermissionRequest"])(
    "keeps the session busy when %s comes right after the idle report",
    async (event) => {
      await working();

      sessions.reported(SESSION, "idle");
      await hook(event, { tool_name: "Bash", tool_use_id: "a" });

      await expect(statusOnceSettled()).resolves.toBe(
        event === "PermissionRequest" ? "needs-input" : "working",
      );
    },
  );

  it.each(["working", "blocked"] as const)(
    "keeps the session working when a %s report comes right after the idle report",
    async (state) => {
      await working();

      sessions.reported(SESSION, "idle");
      sessions.reported(SESSION, state);

      await expect(statusOnceSettled()).resolves.toBe("working");
    },
  );

  it("is not kept working by a tool that ends after the idle report", async () => {
    await working();

    sessions.reported(SESSION, "idle");
    await hook("PostToolUse", { tool_use_id: "a" });

    await expect(statusOnceSettled()).resolves.toBe("idle");
  });

  it("never leaves idle on a working report alone", async () => {
    sessions.reported(SESSION, "working");

    await expect(statusOnceSettled()).resolves.toBe("idle");
  });

  describe("on a claude that has not started yet", () => {
    it("needs input while claude waits for an answer in its terminal, and says so once", async () => {
      const seen: SessionInputNeededEvent[] = [];
      bed.module.get(EventBus).subscribe((event) => {
        if (event instanceof SessionInputNeededEvent) seen.push(event);
      });

      sessions.reported(SESSION, "blocked");
      sessions.reported(SESSION, "blocked");
      await applied();

      await expect(status()).resolves.toBe("needs-input");
      expect(seen).toEqual([
        new SessionInputNeededEvent(
          TASK,
          SESSION,
          "permission",
          "Claude Code waits for an answer in its terminal before it starts",
        ),
      ]);
    });

    it("works once the answer let its prompt go", async () => {
      sessions.reported(SESSION, "blocked");

      await hook("UserPromptSubmit");

      await expect(statusOnceSettled()).resolves.toBe("working");
    });

    it.each(["working", "done", "idle"] as const)(
      "no longer needs input once claude reports %s, hooks or not",
      async (state) => {
        sessions.reported(SESSION, "blocked");
        sessions.reported(SESSION, state);
        await applied();

        await expect(status()).resolves.toBe("idle");
      },
    );

    it("no longer needs input once the claude ends on a refusal", async () => {
      sessions.reported(SESSION, "blocked");
      await sessions.ended(SESSION, { code: 0, signal: null, error: null });

      await expect(status()).resolves.toBe("idle");
    });

    it("leaves the hooks alone to say a started claude needs input", async () => {
      await working();
      await hook("Stop");

      sessions.reported(SESSION, "blocked");

      await expect(statusOnceSettled()).resolves.toBe("unread");
    });
  });

  it("ends a working reply as a reply that ended when claude reports done and no end of reply comes", async () => {
    await working();

    sessions.reported(SESSION, "done");
    await sleep(INTERRUPTED_MS * 2);

    await expect(status()).resolves.toBe("working");
    await vi.waitFor(async () => {
      await expect(status()).resolves.toBe("unread");
    });
  });

  it("ends it at idle on the viewed session", async () => {
    await sessions.view(SESSION);
    await working();

    sessions.reported(SESSION, "done");

    await vi.waitFor(async () => {
      await expect(status()).resolves.toBe("idle");
    });
  });

  it("leaves the reply a new prompt started when done came just before", async () => {
    await working();

    sessions.reported(SESSION, "done");
    sessions.reported(SESSION, "working");
    await hook("UserPromptSubmit");

    await expect(statusOnceSettled()).resolves.toBe("working");
  });

  it("changes nothing when the end of reply was reported, and the root keeps reporting working for a background subagent", async () => {
    await working();
    await hook("Stop");

    sessions.reported(SESSION, "working");
    sessions.reported(SESSION, "working");

    await expect(statusOnceSettled()).resolves.toBe("unread");
  });

  it("never erases unread or failed", async () => {
    await working();
    await hook("StopFailure");

    sessions.reported(SESSION, "idle");

    await expect(statusOnceSettled()).resolves.toBe("failed");
  });

  it("keeps the report that ended a reply as a session event, and no other", async () => {
    await working();

    sessions.reported(SESSION, "working");
    sessions.reported(SESSION, "idle");
    await vi.waitFor(async () => {
      await expect(status()).resolves.toBe("idle");
    });
    sessions.reported(SESSION, "idle");
    await statusOnceSettled();

    await bed.module.get(SessionEventLogService).beforeApplicationShutdown();
    const events = await bed.module
      .get<symbol, SessionEventRepositoryPort>(SESSION_EVENT_REPOSITORY)
      .findAll();
    expect(
      events
        .filter(({ event }) => event === "StatusReport")
        .map(({ n, status: led, payload }) => ({ n, status: led, payload })),
    ).toEqual([{ n: 0, status: "idle", payload: { state: "idle" } }]);
  });

  it("forgets the report that waited when the claude of the session ends", async () => {
    await working();
    const events = bed.module.get<symbol, SessionEventRepositoryPort>(
      SESSION_EVENT_REPOSITORY,
    );

    sessions.reported(SESSION, "idle");
    await sessions.ended(SESSION, { code: 0, signal: null, error: null });
    await statusOnceSettled();

    await bed.module.get(SessionEventLogService).beforeApplicationShutdown();
    expect(
      (await events.findAll()).filter(({ event }) => event === "StatusReport"),
    ).toEqual([]);
  });

  it("writes nothing once the app quits", async () => {
    await working();

    sessions.reported(SESSION, "idle");
    await sessions.quitting();
    sessions.reported(SESSION, "idle");

    await expect(statusOnceSettled()).resolves.toBe("working");
  });
});
