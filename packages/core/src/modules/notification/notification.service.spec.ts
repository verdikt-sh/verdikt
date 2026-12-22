import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import type { CommentArrival } from "@repo/core/modules/comment/comment.service";
import { CommentsPulledEvent } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import { STEP_FAILED_WITHOUT_REASON } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { CommentNotificationService } from "@repo/core/modules/notification/services/comment-notification/comment-notification.service";
import { SessionNotificationService } from "@repo/core/modules/notification/services/session-notification/session-notification.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import { firstSessionIdOf } from "@repo/core/test-utils/task-creation-testing";
import {
  connectTeam,
  pullTheirs,
  THEIR_OWNER,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = CONNECTED_ORGANISATION_ID;
const THREAD = "0190a3c2-7b1e-7c00-8000-0000000000d1";
const STRANGER = "0190a3c2-7b1e-7c00-8000-0000000000f9";

function commentId(n: number): string {
  return `0190a3c2-7b1e-7c00-a000-${String(n).padStart(12, "0")}`;
}

function arrival(
  seq: number,
  change: Partial<CommentArrival> = {},
): CommentArrival {
  return {
    commentId: commentId(seq),
    threadId: THREAD,
    taskId: theirTaskId(1),
    path: "docs/plan.md",
    author: THEIR_OWNER,
    body: `comment ${seq}`,
    isReply: false,
    iWroteInThread: false,
    documentMine: true,
    memberTask: true,
    seq,
    ...change,
  };
}

function pullsOn(
  bed: NotificationBed,
): (reached: number, arrivals?: CommentArrival[]) => Promise<void> {
  return (reached, arrivals = []) =>
    bed.module
      .get(CommentNotificationService)
      .handle(new CommentsPulledEvent(ORG, reached, arrivals));
}

describe("the notifications", () => {
  let directory: string;
  let bed: NotificationBed;
  let notifier: FakeNotifierAdapter;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
    bed = await bootNotifications(directory);
    ({ notifier } = bed);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  function turnOff(
    name:
      | "notifyReplyFinished"
      | "notifyNeedsYou"
      | "notifyComments"
      | "notificationSound",
  ): Promise<void> {
    return bed.module.get(PreferenceService).set(name, false);
  }

  function turnOn(name: "notifyComments"): Promise<void> {
    return bed.module.get(PreferenceService).set(name, true);
  }

  function pulled(
    reached: number,
    arrivals: CommentArrival[] = [],
  ): Promise<void> {
    return pullsOn(bed)(reached, arrivals);
  }

  describe("a session", () => {
    const SESSION_ONE = firstSessionIdOf(documentTaskId(1));
    const SESSION_TWO = firstSessionIdOf(documentTaskId(2));

    beforeEach(async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      await bed.createTask({ index: 2, title: "Fix the board" });
      await bed.module.get(SessionService).rename(SESSION_TWO, "Board fix");
    });

    function finished(
      sessionId: string,
      lastMessage: string | null = "Done.",
    ): Promise<void> {
      const taskId =
        sessionId === SESSION_ONE ? documentTaskId(1) : documentTaskId(2);
      return bed.module
        .get(SessionNotificationService)
        .handle(new SessionReplyFinishedEvent(taskId, sessionId, lastMessage));
    }

    it("aims a finished reply at the session that finished, not the one of another task (Orca #15943)", async () => {
      await finished(SESSION_TWO, "The board  loads\nagain.");

      expect(notifier.notified).toEqual([
        {
          id: expect.stringMatching(
            new RegExp(`^reply-finished:${SESSION_TWO}:`),
          ),
          kind: "reply-finished",
          title: "Board fix",
          subtitle: "Finished · in Fix the board",
          body: "The board loads again.",
          target: {
            kind: "session",
            taskId: documentTaskId(2),
            sessionId: SESSION_TWO,
          },
          sound: true,
        },
      ]);
    });

    it("gives every call its own id, so a second finished reply of the same session is not taken for the first", async () => {
      await finished(SESSION_TWO);
      await finished(SESSION_TWO);

      const [first, second] = notifier.notified;
      expect(first?.id).not.toBe(second?.id);
    });

    it("says nothing of a finished reply once the flow step of its session moved on, and still says when it needs the user", async () => {
      vi.spyOn(bed.module.get(FlowService), "movedOnFrom").mockResolvedValue(
        true,
      );

      await finished(SESSION_ONE);
      await bed.module
        .get(SessionNotificationService)
        .handle(
          new SessionInputNeededEvent(
            documentTaskId(1),
            SESSION_ONE,
            "answer",
            "Which branch?",
          ),
        );

      expect(notifier.notified.map(({ kind }) => kind)).toEqual(["needs-you"]);
    });

    it("says what the session waits for when it needs the user", async () => {
      await bed.module
        .get(SessionNotificationService)
        .handle(
          new SessionInputNeededEvent(
            documentTaskId(2),
            SESSION_TWO,
            "permission",
            "Run pnpm test",
          ),
        );

      expect(notifier.notified).toEqual([
        expect.objectContaining({
          kind: "needs-you",
          title: "Board fix",
          subtitle: "Needs your permission · in Fix the board",
          body: "Run pnpm test",
          target: {
            kind: "session",
            taskId: documentTaskId(2),
            sessionId: SESSION_TWO,
          },
        }),
      ]);
      expect(notifier.notified[0]?.id).toMatch(/^needs-you:/);
    });

    it("says nothing for a kind the user turned off, and still says the other", async () => {
      await turnOff("notifyReplyFinished");

      await finished(SESSION_ONE);
      await bed.module
        .get(SessionNotificationService)
        .handle(
          new SessionInputNeededEvent(
            documentTaskId(1),
            SESSION_ONE,
            "answer",
            "Which branch?",
          ),
        );

      expect(notifier.notified.map(({ kind }) => kind)).toEqual(["needs-you"]);
    });

    it("says nothing when the user needs no one to tell them a session needs them", async () => {
      await turnOff("notifyNeedsYou");

      await bed.module
        .get(SessionNotificationService)
        .handle(
          new SessionInputNeededEvent(
            documentTaskId(1),
            SESSION_ONE,
            "answer",
            "Which branch?",
          ),
        );

      expect(notifier.notified).toEqual([]);
    });

    it("plays no sound once the user turned the sound off", async () => {
      await turnOff("notificationSound");

      await finished(SESSION_ONE);

      expect(notifier.notified.map(({ sound }) => sound)).toEqual([false]);
    });

    it("clears the system notification of a session once the user views it", async () => {
      await bed.module
        .get(SessionNotificationService)
        .handle(new SessionViewedEvent(SESSION_TWO));

      expect(notifier.sessionsCleared).toEqual([SESSION_TWO]);
      expect(notifier.notified).toEqual([]);
    });

    it("reaches the notifier through the event bus", async () => {
      bed.module
        .get(EventBus)
        .publish(
          new SessionReplyFinishedEvent(documentTaskId(1), SESSION_ONE, null),
        );

      await vi.waitFor(() => {
        expect(notifier.notified).toHaveLength(1);
      });
    });
  });

  describe("a flow step", () => {
    const RUN = "0190a3c2-7b1e-7c00-8000-0000000000e1";

    function suspended(taskId: string): Promise<void> {
      return bed.module.get(StepNotificationService).handle(
        new FlowStepSuspendedEvent({
          runId: RUN,
          taskId,
          seq: 2,
          flow: "ship",
          waitsFor: "answer",
          text: "Open the PR as a draft?",
        }),
      );
    }

    it("says the step of a flow waits for the user, in its task, and opens that step", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });

      await suspended(documentTaskId(1));

      expect(notifier.notified).toEqual([
        {
          id: `needs-you:${RUN}:2`,
          kind: "needs-you",
          title: "/ship",
          subtitle: "Has a question · in Ship the sync",
          body: "Open the PR as a draft?",
          target: {
            kind: "step",
            taskId: documentTaskId(1),
            runId: RUN,
            seq: 2,
          },
          sound: true,
        },
      ]);
    });

    it("says nothing when the user needs no one to tell them a step needs them", async () => {
      await turnOff("notifyNeedsYou");

      await suspended(documentTaskId(1));
      await budgetReached(documentTaskId(1));

      expect(notifier.notified).toEqual([]);
    });

    function budgetReached(taskId: string): Promise<void> {
      return bed.module.get(StepNotificationService).handle(
        new FlowBudgetReachedEvent({
          runId: RUN,
          taskId,
          seq: 4,
          flow: "ship",
          label: "careful",
          kind: "skill",
        }),
      );
    }

    it("says a variant reached its budget, in its task, and opens that variant", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });

      await budgetReached(documentTaskId(1));

      expect(notifier.notified).toEqual([
        {
          id: `budget:${RUN}:4`,
          kind: "needs-you",
          title: "/ship",
          subtitle: "Budget reached · careful · in Ship the sync",
          body: "This variant stopped at its budget. The run went on.",
          target: {
            kind: "step",
            taskId: documentTaskId(1),
            runId: RUN,
            seq: 4,
          },
          sound: true,
        },
      ]);
    });
  });

  describe("the end of a flow step or run", () => {
    const RUN = "0190a3c2-7b1e-7c00-8000-0000000000e2";
    const ENDED = new Date("2026-12-01T10:09:00.000Z");

    function stepFailed(failure: string | null): Promise<void> {
      return bed.module.get(StepNotificationService).handle(
        new FlowStepFailedEvent({
          runId: RUN,
          taskId: documentTaskId(1),
          seq: 3,
          flow: "ship",
          step: "deep",
          failure,
        }),
      );
    }

    function runEnded(status: "success" | "failed"): Promise<void> {
      return bed.module.get(StepNotificationService).handle(
        new FlowRunEndedEvent({
          runId: RUN,
          taskId: documentTaskId(1),
          seq: 5,
          flow: "ship-compare",
          status,
          at: ENDED,
        }),
      );
    }

    beforeEach(async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
    });

    it("says a step failed, why, and opens that step", async () => {
      await stepFailed("The script exited with 1.");
      await stepFailed(null);

      expect(notifier.notified).toEqual([
        {
          id: `step-failed:${RUN}:3`,
          kind: "needs-you",
          title: "/ship",
          subtitle: "Failed · deep · in Ship the sync",
          body: "The script exited with 1.",
          target: {
            kind: "step",
            taskId: documentTaskId(1),
            runId: RUN,
            seq: 3,
          },
          sound: true,
        },
        expect.objectContaining({ body: STEP_FAILED_WITHOUT_REASON }),
      ]);
    });

    it("says a run finished like a finished reply, and a failed run like a call", async () => {
      await runEnded("success");
      await runEnded("failed");

      expect(notifier.notified).toEqual([
        {
          id: `run-ended:${RUN}:${String(ENDED.getTime())}`,
          kind: "reply-finished",
          title: "/ship-compare",
          subtitle: "Finished · in Ship the sync",
          body: "The run finished.",
          target: {
            kind: "step",
            taskId: documentTaskId(1),
            runId: RUN,
            seq: 5,
          },
          sound: true,
        },
        expect.objectContaining({
          kind: "needs-you",
          subtitle: "Failed · in Ship the sync",
        }),
      ]);
    });

    it("follows the kind the user turned off", async () => {
      await turnOff("notifyReplyFinished");

      await runEnded("success");
      await runEnded("failed");
      await stepFailed(null);

      expect(notifier.notified.map(({ subtitle }) => subtitle)).toEqual([
        "Failed · in Ship the sync",
        "Failed · deep · in Ship the sync",
      ]);
    });
  });

  describe("the comments", () => {
    beforeEach(async () => {
      await connectTeam(bed);
      await pullTheirs(bed, { tasks: [theirTask(1)] });
    });

    it("says nothing on the first pull of an organisation, not even for the comments it brings", async () => {
      await pulled(5, [arrival(3), arrival(5)]);

      expect(notifier.notified).toEqual([]);
    });

    it("says nothing for a comment the first pull already reached, even when a later page brings it", async () => {
      await pulled(5, [arrival(1)]);

      await pulled(5, [arrival(4)]);

      expect(notifier.notified).toEqual([]);
    });

    it("tells the user of a comment on their document, named after its author and its document", async () => {
      await pulled(5);

      await pulled(6, [arrival(6, { body: "Can we  split\nthis?" })]);

      expect(notifier.notified).toEqual([
        {
          id: `comment:${commentId(6)}`,
          kind: "comment",
          title: "Grace commented on plan.md",
          subtitle: "in Their task 1",
          body: "Can we split this?",
          target: {
            kind: "thread",
            orgId: ORG,
            taskId: theirTaskId(1),
            memberTask: true,
            path: "docs/plan.md",
            threadId: THREAD,
          },
          sound: true,
        },
      ]);
    });

    it("says a reply was posted in a thread the user wrote in, and names an author the directory does not know", async () => {
      await pulled(5);

      await pulled(6, [
        arrival(6, {
          author: STRANGER,
          isReply: true,
          documentMine: false,
          iWroteInThread: true,
        }),
      ]);

      expect(notifier.notified.map(({ title }) => title)).toEqual([
        "Someone replied on plan.md",
      ]);
    });

    it("says nothing of a comment on someone else's document in a thread the user never wrote in", async () => {
      await pulled(5);

      await pulled(6, [arrival(6, { documentMine: false })]);

      expect(notifier.notified).toEqual([]);
    });

    it("says a comment once, even when a replayed page brings it again (Orca #47759)", async () => {
      await pulled(5);

      await pulled(6, [arrival(6)]);
      await pulled(6, [arrival(6)]);

      expect(notifier.notified).toHaveLength(1);
    });

    it("never goes back, so a pull that answers an older head says nothing again", async () => {
      await pulled(5);
      await pulled(10, [arrival(10)]);

      await pulled(7, [arrival(7), arrival(8)]);

      expect(notifier.notified.map(({ id }) => id)).toEqual([
        `comment:${commentId(10)}`,
      ]);
    });

    it("tells the comments of one pull in the order the server numbered them", async () => {
      await pulled(5);

      await pulled(8, [arrival(8), arrival(6), arrival(7)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual([
        "comment 6",
        "comment 7",
        "comment 8",
      ]);
    });

    it("moves past the comments it did not tell while the user turned comments off, so turning them back on brings no flood", async () => {
      await pulled(5);
      await turnOff("notifyComments");

      await pulled(7, [arrival(6), arrival(7)]);
      await turnOn("notifyComments");
      await pulled(7, [arrival(6), arrival(7)]);
      await pulled(8, [arrival(8)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual(["comment 8"]);
    });
  });
});

describe("the comments, across a restart", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-notification-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("tells the comments posted while the app was closed, from where it stopped (HumanLayer)", async () => {
    const before = await bootNotifications(directory, { onDisk: true });
    await connectTeam(before);
    await pullsOn(before)(5);
    await pullsOn(before)(6, [arrival(6)]);
    await before.module.close();

    const after = await bootNotifications(directory, { onDisk: true });
    try {
      await pullsOn(after)(8, [arrival(6), arrival(7), arrival(8)]);

      expect(after.notifier.notified.map(({ body }) => body)).toEqual([
        "comment 7",
        "comment 8",
      ]);
    } finally {
      await after.module.close();
    }
  });
});
