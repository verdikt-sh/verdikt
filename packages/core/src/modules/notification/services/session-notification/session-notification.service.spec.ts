import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SessionNotificationService } from "@repo/core/modules/notification/services/session-notification/session-notification.service";
import { SessionProgramFailedEvent } from "@repo/core/modules/session/domain/session/session-program-failed.event";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = documentTaskId(1);
const SESSION = firstSessionIdOf(TASK);
const FAILED_ID = `agent-failed:${SESSION}`;

describe("SessionNotificationService, when an agent fails", () => {
  let directory: string;
  let bed: NotificationBed;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
    await bed.createTask({ index: 1, title: "Ship the sync" });
    await bed.module.get(SessionService).rename(SESSION, "Board fix");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function told(
    event: Parameters<SessionNotificationService["handle"]>[0],
  ): Promise<void> {
    return bed.module.get(SessionNotificationService).handle(event);
  }

  function replyFailed(signInCommand: string | null = null): Promise<void> {
    return told(
      new SessionReplyFailedEvent(TASK, SESSION, null, signInCommand),
    );
  }

  function crashed(
    exit: Partial<SessionProgramFailedEvent["props"]["exit"]>,
  ): Promise<void> {
    return told(
      new SessionProgramFailedEvent({
        taskId: TASK,
        sessionId: SESSION,
        exit: { code: null, signal: null, error: null, ...exit },
        at: new Date("2026-12-01T10:09:00.000Z"),
      }),
    );
  }

  it("says an error ended a reply, and opens its session", async () => {
    await replyFailed();

    expect(bed.notifier.notified).toEqual([
      {
        id: FAILED_ID,
        kind: "step-failed",
        title: "Board fix",
        subtitle: "Failed · in Ship the sync",
        body: "An error ended its reply. Open the session to go on.",
        target: { kind: "session", taskId: TASK, sessionId: SESSION },
        sound: true,
      },
    ]);
  });

  it("says how to sign in when the agent is not", async () => {
    await replyFailed("/login");

    expect(bed.notifier.notified).toEqual([
      expect.objectContaining({
        id: FAILED_ID,
        body: "Type /login in its session, then send a message to go on. The agent is signed out.",
      }),
    ]);
  });

  it("says how the program of an agent ended", async () => {
    await crashed({ code: 3 });
    await crashed({ signal: "SIGKILL" });

    expect(bed.notifier.notified.map(({ body }) => body)).toEqual([
      "The agent's program ended with exit code 3.",
      "The agent's program was stopped by SIGKILL.",
    ]);
  });

  it("leaves a crash to the flow that tells it, and still says a failed reply", async () => {
    vi.spyOn(bed.module.get(FlowService), "tellsFailureOf").mockResolvedValue(
      true,
    );

    await crashed({ code: 3 });
    expect(bed.notifier.notified).toEqual([]);

    await replyFailed();
    expect(bed.notifier.notified).toHaveLength(1);
  });

  it("clears the failure once the user writes again, so the next one is told", async () => {
    await replyFailed();
    await told(new SessionPromptSubmittedEvent(TASK, SESSION, null));
    await told(new SessionPromptSubmittedEvent(TASK, SESSION, null));

    expect(
      bed.notifier.cleared.filter(
        (scope) => scope.kind === "notification" && scope.id === FAILED_ID,
      ),
    ).toHaveLength(1);
  });
});
