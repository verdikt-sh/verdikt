import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import type { CommentArrival } from "@repo/core/modules/comment/comment.service";
import { CommentsPulledEvent } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import { ChildRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-ended.event";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import {
  NOTIFIED_COMMENT_CURSOR_REPOSITORY,
  type NotifiedCommentCursorRepositoryPort,
} from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import { STEP_FAILED_WITHOUT_REASON } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { CommentNotificationService } from "@repo/core/modules/notification/services/comment-notification/comment-notification.service";
import { SessionNotificationService } from "@repo/core/modules/notification/services/session-notification/session-notification.service";
import { StepClearanceService } from "@repo/core/modules/notification/services/step-clearance/step-clearance.service";
import { StepNotificationService } from "@repo/core/modules/notification/services/step-notification/step-notification.service";
import { ToolQuestionNotificationService } from "@repo/core/modules/notification/services/tool-question-notification/tool-question-notification.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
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
    writtenWith: null,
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
): (
  reached: number | { reached: number; cursor: number },
  arrivals?: CommentArrival[],
) => Promise<void> {
  return (reached, arrivals = []) => {
    const page =
      typeof reached === "number" ? { reached, cursor: reached } : reached;
    return bed.module
      .get(CommentNotificationService)
      .handle(new CommentsPulledEvent(ORG, { ...page, arrivals }));
  };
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

  async function choose(
    events: readonly NotificationEventName[],
    isOn: boolean,
  ): Promise<void> {
    const notifications = bed.module.get(NotificationService);
    for (const event of events) {
      await notifications.choose({ tool: null, event, isOn });
    }
  }

  function turnOff(...events: NotificationEventName[]): Promise<void> {
    return choose(events, false);
  }

  function turnOn(...events: NotificationEventName[]): Promise<void> {
    return choose(events, true);
  }

  function told(
    event: Parameters<StepClearanceService["handle"]>[0],
  ): Promise<void> {
    return bed.module.get(StepClearanceService).handle(event);
  }

  function toldFailed(runId: string): Promise<void> {
    return bed.module.get(StepNotificationService).handle(
      new FlowStepFailedEvent({
        runId,
        taskId: documentTaskId(1),
        seq: 3,
        flow: "ship",
        step: "deep",
        failure: null,
        limit: null,
      }),
    );
  }

  function pulled(
    reached: number | { reached: number; cursor: number },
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

    it("names the variant a session plays, when it needs the user and when it finished", async () => {
      vi.spyOn(bed.module.get(FlowService), "itemLabelOf").mockResolvedValue(
        "careful",
      );

      await bed.module
        .get(SessionNotificationService)
        .handle(
          new SessionInputNeededEvent(
            documentTaskId(2),
            SESSION_TWO,
            "answer",
            "Which branch?",
          ),
        );
      await finished(SESSION_TWO);

      expect(notifier.notified.map(({ subtitle }) => subtitle)).toEqual([
        "Has a question · careful · in Fix the board",
        "Finished · careful · in Fix the board",
      ]);
    });

    it("says nothing for a kind the user turned off, and still says the other", async () => {
      await turnOff("reply-finished");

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
      await turnOff("agent-ask", "step-ask", "tool-ask", "budget-reached");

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
      await bed.module.get(PreferenceService).set("notificationSound", false);

      await finished(SESSION_ONE);

      expect(notifier.notified.map(({ sound }) => sound)).toEqual([false]);
    });

    it("clears the system notification of a session once the user views it", async () => {
      await bed.module
        .get(SessionNotificationService)
        .handle(new SessionViewedEvent(SESSION_TWO));

      expect(notifier.cleared).toEqual([
        { kind: "session", sessionId: SESSION_TWO },
      ]);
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
          choices: [],
        }),
      );
    }

    it("says what a tool asks from a step, and takes it back once it is answered", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      const props = {
        questionId: "question",
        caller: {
          kind: "flow",
          taskId: documentTaskId(1),
          runId: RUN,
          stepSeq: 2,
          attempt: 0,
          flow: "ship",
        },
      } as const;
      const events = bed.module.get(EventBus);

      events.publish(
        new ToolQuestionOpenedEvent({
          ...props,
          request: "Trust the changed tool go?",
        }),
      );
      events.publish(new ToolQuestionClosedEvent(props));

      const id = `needs-you:${RUN}:2`;
      await vi.waitFor(() => {
        expect(notifier.cleared).toEqual([{ kind: "notification", id }]);
      });
      expect(notifier.notified).toMatchObject([
        {
          id,
          title: "/ship",
          subtitle: "Needs your approval · in Ship the sync",
          body: "Trust the changed tool go?",
          target: { kind: "step", runId: RUN, seq: 2 },
        },
      ]);
    });

    it("takes back what a tool asked from a session once it is answered, and nothing else", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      const events = bed.module.get(EventBus);
      const taskId = documentTaskId(1);
      events.publish(
        new SessionInputNeededEvent(taskId, STRANGER, "permission", "Run it?"),
      );
      events.publish(
        new SessionInputNeededEvent(
          taskId,
          STRANGER,
          "permission",
          "Trust the new tool go?",
          "question",
        ),
      );
      events.publish(
        new ToolQuestionClosedEvent({
          questionId: "question",
          caller: {
            kind: "agent",
            taskId,
            sessionId: STRANGER,
            agent: "Claude",
          },
        }),
      );

      const id = `needs-you:${STRANGER}:question`;
      await vi.waitFor(() => {
        expect(notifier.cleared).toEqual([{ kind: "notification", id }]);
      });
      const ids = notifier.notified.map((notification) => notification.id);
      expect(ids).toHaveLength(2);
      expect(ids).toContain(id);
    });

    it("leaves what a tool asks from a session to that session", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      await bed.module.get(ToolQuestionNotificationService).handle(
        new ToolQuestionOpenedEvent({
          questionId: "question",
          caller: {
            kind: "agent",
            taskId: documentTaskId(1),
            sessionId: STRANGER,
            agent: "Claude",
          },
          request: "Run go?",
        }),
      );

      expect(notifier.notified).toEqual([]);
    });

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
      await turnOff("agent-ask", "step-ask", "tool-ask", "budget-reached");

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

    function stepFailed(
      failure: string | null,
      limit: { max: number; target: string } | null = null,
    ): Promise<void> {
      return bed.module.get(StepNotificationService).handle(
        new FlowStepFailedEvent({
          runId: RUN,
          taskId: documentTaskId(1),
          seq: 3,
          flow: "ship",
          step: "deep",
          failure,
          limit,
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
          kind: "step-failed",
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

    it("says a step that failed at the limit of its loop needs the user, not that it failed", async () => {
      await stepFailed("exit 1", { max: 3, target: "fix" });
      await stepFailed("exit 1", { max: 1, target: "fix" });

      expect(notifier.notified).toMatchObject([
        {
          id: `step-failed:${RUN}:3`,
          kind: "needs-you",
          subtitle: "Needs you · deep · in Ship the sync",
          body: "Went back to fix 3 times, the most this flow allows.",
        },
        { body: "Went back to fix 1 time, the most this flow allows." },
      ]);
    });

    it("names the item of a foreach step that failed, unless its trail already does", async () => {
      const flows = bed.module.get(FlowService);
      vi.spyOn(flows, "itemLabelOf").mockResolvedValue("api");
      await stepFailed(null);
      vi.spyOn(flows, "trailOf").mockResolvedValue(["api", "deep"]);
      await stepFailed(null);

      expect(
        notifier.notified.map(({ title, subtitle }) => [title, subtitle]),
      ).toEqual([
        ["/ship", "Failed · deep · api · in Ship the sync"],
        ["api › deep", "Failed · deep · in Ship the sync"],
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

    async function everyEnd(): Promise<void> {
      await runEnded("success");
      await runEnded("failed");
      await stepFailed(null);
    }

    it("says nothing of a step that failed or a run that ended once the user turned the flows off", async () => {
      await turnOff("flow-failed", "flow-stuck", "flow-finished");

      await everyEnd();

      expect(notifier.notified).toEqual([]);
    });

    it("still says them when the user turned off what the sessions tell", async () => {
      await turnOff("reply-finished");
      await turnOff("agent-ask", "step-ask", "tool-ask", "budget-reached");

      await everyEnd();

      expect(notifier.notified).toHaveLength(3);
    });
  });

  describe("what a flow no longer waits for", () => {
    const RUN = "0190a3c2-7b1e-7c00-8000-0000000000e3";
    const OTHER_RUN = "0190a3c2-7b1e-7c00-8000-0000000000e4";
    const AT = new Date("2026-12-01T10:09:00.000Z");

    function stepStarted(runId: string): Promise<void> {
      return told(
        new FlowStepStartedEvent({
          runId,
          taskId: documentTaskId(1),
          seq: 4,
          flow: "ship",
          level: "project",
          step: 1,
          steps: 3,
          at: AT,
        }),
      );
    }

    it("clears a question once it is answered, even with its notifications off", async () => {
      await turnOff("agent-ask", "step-ask", "tool-ask", "budget-reached");

      await told(
        new FlowAskClosedEvent({ runId: RUN, seq: 2, askId: `${RUN}/2` }),
      );

      expect(notifier.cleared).toEqual([
        { kind: "notification", id: `needs-you:${RUN}:2` },
      ]);
    });

    it("clears the failed steps of a run once it goes on, and none of another run", async () => {
      await stepStarted(RUN);

      expect(notifier.cleared).toEqual([{ kind: "failed-steps", runId: RUN }]);
    });

    it("clears the failed steps of a run once it ends, a child run as any other", async () => {
      await told(
        new FlowRunEndedEvent({
          runId: RUN,
          taskId: documentTaskId(1),
          seq: 3,
          flow: "ship",
          status: "success",
          at: AT,
        }),
      );
      await told(
        new ChildRunEndedEvent({
          runId: OTHER_RUN,
          parent: { runId: RUN, seq: 1 },
        }),
      );

      expect(notifier.cleared).toEqual([
        { kind: "failed-steps", runId: RUN },
        { kind: "failed-steps", runId: OTHER_RUN },
      ]);
    });

    it("keeps the failed step a run waits on when its start was refused, though the step said it started", async () => {
      vi.spyOn(
        bed.module.get(FlowService),
        "waitsOnFailedStep",
      ).mockResolvedValue(true);

      await stepStarted(RUN);

      expect(notifier.cleared).toEqual([]);
    });

    it("tells a step that fails again, by letting go of its failure before", async () => {
      await toldFailed(RUN);

      expect(notifier.cleared).toEqual([{ kind: "failed-steps", runId: RUN }]);
      expect(notifier.notified).toHaveLength(1);
    });

    it("clears a question after it showed, though it is answered while its notification is prepared", async () => {
      const order: string[] = [];
      const read = Promise.withResolvers<string[]>();
      vi.spyOn(bed.module.get(FlowService), "trailOf").mockReturnValue(
        read.promise,
      );
      vi.spyOn(notifier, "notify").mockImplementation(({ id }) => {
        order.push(`shows ${id}`);
        return Promise.resolve();
      });
      vi.spyOn(notifier, "clear").mockImplementation((scope) => {
        order.push(`clears ${scope.kind === "notification" ? scope.id : ""}`);
        return Promise.resolve();
      });

      const shown = bed.module.get(StepNotificationService).handle(
        new FlowStepSuspendedEvent({
          runId: RUN,
          taskId: documentTaskId(1),
          seq: 2,
          flow: "ship",
          waitsFor: "answer",
          text: "Ship it?",
          choices: [],
        }),
      );
      const cleared = told(
        new FlowAskClosedEvent({ runId: RUN, seq: 2, askId: `${RUN}/2` }),
      );
      read.resolve([]);
      await Promise.all([shown, cleared]);

      expect(order).toEqual([
        `shows needs-you:${RUN}:2`,
        `clears needs-you:${RUN}:2`,
      ]);
    });

    it("says the script of a step asks to go on, and clears it once answered", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      const flows = bed.module.get(FlowService);
      vi.spyOn(flows, "trailOf").mockResolvedValue(["careful", "tidy"]);
      const questions = bed.module.get(CommandQuestionService);

      const asked = await questions.ask({
        owner: { kind: "step", taskId: documentTaskId(1), runId: RUN, seq: 2 },
        asker: "The script",
        action: "delete the document",
        subjects: ['"notes.md"'],
        details: [],
        cannotUndo: true,
        lasting: null,
        review: null,
        calls: [],
        hidden: null,
        key: "delete notes",
        run: () =>
          Promise.resolve({ outcome: "done", message: null, data: null }),
      });
      const questionId = asked?.id ?? "";
      await vi.waitFor(() => {
        expect(notifier.notified).toHaveLength(1);
      });
      expect(notifier.notified).toEqual([
        {
          id: `needs-you:${RUN}:2:${questionId}`,
          kind: "needs-you",
          title: "careful › tidy",
          subtitle: "Needs your permission · in Ship the sync",
          body: 'The script wants to delete the document "notes.md"',
          target: {
            kind: "step",
            taskId: documentTaskId(1),
            runId: RUN,
            seq: 2,
          },
          sound: true,
        },
      ]);

      await questions.answer(questionId, {
        allowed: false,
        hidden: null,
        settled: false,
        published: null,
      });
      await vi.waitFor(() => {
        expect(notifier.cleared).toContainEqual({
          kind: "notification",
          id: `needs-you:${RUN}:2:${questionId}`,
        });
      });
    });

    it("tells nothing of a task turned off, even when it turns off while a notification is prepared", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      const tasks = bed.module.get(TaskService);
      const title = Promise.withResolvers<string | null>();
      vi.spyOn(tasks, "titleOf").mockReturnValue(title.promise);

      const failed = toldFailed(RUN);
      await bed.turnTask({ index: 1, state: "off" });
      title.resolve("Ship the sync");
      await failed;

      expect(notifier.notified).toEqual([]);
    });

    it("clears everything a run told once the user stops it", async () => {
      await told(
        new FlowRunStoppedEvent({ runId: RUN, taskId: documentTaskId(1) }),
      );

      expect(notifier.cleared).toEqual([{ kind: "run", runId: RUN }]);
    });

    it("clears what a task told once it is archived or turned off, not when it is turned on", async () => {
      await told(new TaskStateChangedEvent(documentTaskId(1), "on"));
      await told(new TaskStateChangedEvent(documentTaskId(1), "off"));

      expect(notifier.cleared).toEqual([
        { kind: "task", taskId: documentTaskId(1) },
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

    it("names the user's own task when the comment is on one of its documents", async () => {
      await bed.createTask({ index: 1, title: "Ship the sync" });
      await pulled(5);

      await pulled(6, [
        arrival(6, { taskId: documentTaskId(1), memberTask: false }),
      ]);

      expect(notifier.notified.map(({ subtitle }) => subtitle)).toEqual([
        "in Ship the sync",
      ]);
    });

    it("says a reply was posted in a thread the user wrote in, and names an author the directory does not know", async () => {
      await pulled(5);

      await pulled(6, [
        arrival(6, {
          author: STRANGER,
          writtenWith: "Grok",
          isReply: true,
          documentMine: false,
          iWroteInThread: true,
        }),
      ]);

      expect(notifier.notified.map(({ title }) => title)).toEqual([
        "Someone via Grok replied on plan.md",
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

    it("tells the comments of every page of a long pull, whose pages all say how far the server reached", async () => {
      await pulled(5);

      await pulled({ reached: 1200, cursor: 500 }, [arrival(6)]);
      await pulled({ reached: 1200, cursor: 699 }, []);
      await pulled({ reached: 1200, cursor: 1200 }, [arrival(700)]);
      await pulled(1201, [arrival(1201), arrival(700)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual([
        "comment 6",
        "comment 700",
        "comment 1201",
      ]);
    });

    it("says nothing again of a comment edited since, when its task leaves the sync window and comes back", async () => {
      await pulled(5);
      await pulled(6, [arrival(6)]);
      await pulled(9);

      await pulled({ reached: 12, cursor: 9 }, [arrival(9)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual(["comment 6"]);
    });

    it("says nothing again of a comment told once, when its task comes back in the very pull that brings its edit (ADR-0263)", async () => {
      await pulled(5);
      await pulled(6, [arrival(6)]);

      await pulled(10, [arrival(9, { commentId: commentId(6) }), arrival(10)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual([
        "comment 6",
        "comment 10",
      ]);
    });

    it("says nothing again of a comment edited in a page it could not take into account (ADR-0263)", async () => {
      await pulled(5);
      await pulled(6, [arrival(6)]);
      vi.spyOn(
        bed.module.get<symbol, NotifiedCommentCursorRepositoryPort>(
          NOTIFIED_COMMENT_CURSOR_REPOSITORY,
        ),
        "getKnowing",
      ).mockRejectedValueOnce(new Error("the database is locked"));
      await pulled(9);

      await pulled(9, [arrival(9, { commentId: commentId(6) })]);

      expect(notifier.notified.map(({ body }) => body)).toEqual(["comment 6"]);
    });

    it("remembers a comment before it shows it, so one whose notification was lost is not told later (ADR-0154)", async () => {
      await pulled(5);
      const notify = vi
        .spyOn(notifier, "notify")
        .mockRejectedValueOnce(new Error("the app stopped"));
      await pulled(6, [arrival(6)]);
      expect(notify).toHaveBeenCalledOnce();

      await pulled(9, [arrival(9, { commentId: commentId(6) })]);

      expect(notify).toHaveBeenCalledOnce();
    });

    it("says nothing of a comment the first pull brought, nor of one that came while comments were off, once they are edited and come back", async () => {
      await pulled(5, [arrival(5)]);
      await turnOff("comment");
      await pulled(6, [arrival(6)]);
      await turnOn("comment");

      await pulled(9, [
        arrival(8, { commentId: commentId(5) }),
        arrival(9, { commentId: commentId(6) }),
      ]);

      expect(notifier.notified).toEqual([]);
    });

    it("tells a comment it passed over once the user wrote in its thread and it comes back edited", async () => {
      await pulled(5);
      await pulled(6, [arrival(6, { documentMine: false })]);

      await pulled(9, [
        arrival(9, {
          commentId: commentId(6),
          documentMine: false,
          iWroteInThread: true,
        }),
      ]);

      expect(notifier.notified.map(({ body }) => body)).toEqual(["comment 9"]);
    });

    it("still tells the next pull after one that could not be read", async () => {
      await pulled(5);
      vi.spyOn(
        bed.module.get<symbol, NotifiedCommentCursorRepositoryPort>(
          NOTIFIED_COMMENT_CURSOR_REPOSITORY,
        ),
        "getKnowing",
      ).mockRejectedValueOnce(new Error("the database is locked"));

      await expect(pulled(6, [arrival(6)])).resolves.toBeUndefined();
      await pulled(7, [arrival(7)]);

      expect(notifier.notified.map(({ body }) => body)).toEqual(["comment 7"]);
      expect(bed.logger.messages("error")).toContain(
        "the comments of a pull could not be notified",
      );
    });

    it("tells the comments of two pulls handled at once, each one time", async () => {
      await pulled(5);

      await Promise.all([
        pulled(7, [arrival(6), arrival(7)]),
        pulled(8, [arrival(7), arrival(8)]),
      ]);

      expect(notifier.notified.map(({ body }) => body)).toEqual([
        "comment 6",
        "comment 7",
        "comment 8",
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
      await turnOff("comment");

      await pulled(7, [arrival(6), arrival(7)]);
      await turnOn("comment");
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

  it("says nothing again, after a restart, of a comment told before it (ADR-0263)", async () => {
    const before = await bootNotifications(directory, { onDisk: true });
    await connectTeam(before);
    await pullsOn(before)(5);
    await pullsOn(before)(6, [arrival(6)]);
    await before.module.close();

    const after = await bootNotifications(directory, { onDisk: true });
    try {
      await pullsOn(after)(9, [
        arrival(8),
        arrival(9, { commentId: commentId(6) }),
      ]);

      expect(after.notifier.notified.map(({ body }) => body)).toEqual([
        "comment 8",
      ]);
    } finally {
      await after.module.close();
    }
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
