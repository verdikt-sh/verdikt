import { TaskActivityDomainService } from "@repo/core/modules/task-activity/domain/services/task-activity/task-activity.domain-service";
import type {
  ActivityRun,
  ActivitySession,
} from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import { describe, expect, it } from "vitest";

const rule = new TaskActivityDomainService();

function run(overrides: Partial<ActivityRun> = {}): ActivityRun {
  return {
    flowName: "ship",
    personal: false,
    status: "running",
    failedStop: false,
    paused: false,
    currentSeq: 6,
    stepIndex: 5,
    stepCount: 8,
    steps: [
      { seq: 5, stepId: "review", round: 0, sub: null },
      { seq: 6, stepId: "review", round: 1, sub: null },
    ],
    ...overrides,
  };
}

function session(
  status: ActivitySession["status"],
  markedUnread = false,
): ActivitySession {
  return { status, markedUnread };
}

describe("the activity of a task", () => {
  it("names the last run of the task, its current step and its round, and counts the sessions by status", () => {
    expect(
      rule.of({
        runs: [run({ flowName: "hotfix", status: "failed" }), run()],
        stepAsks: false,
        sessions: [
          session("working"),
          session("working"),
          session("needs-input"),
          session("failed"),
          session("unread"),
          session("idle", true),
          session("idle"),
        ],
      }),
    ).toEqual({
      flow: {
        name: "ship",
        personal: false,
        status: "running",
        step: "review",
        round: 1,
        index: 5,
        count: 8,
        paused: false,
      },
      sessions: 7,
      working: 2,
      needsInput: 1,
      failed: 1,
      unread: 2,
    });
  });

  it.each([
    { last: run(), shown: "suspended" },
    { last: run({ status: "waiting", failedStop: true }), shown: "failed" },
    { last: run({ status: "success" }), shown: "success" },
  ])(
    "says $shown while a tool asks the user from a step of the task",
    ({ last, shown }) => {
      expect(
        rule.of({ runs: [last], sessions: [], stepAsks: true }).flow,
      ).toMatchObject({ status: shown, step: "review" });
    },
  );

  it("says a run that waits on its failed step failed, and any other run that waits is waiting", () => {
    const shown = [true, false].map(
      (failedStop) =>
        rule.of({
          runs: [run({ status: "waiting", failedStop })],
          stepAsks: false,
          sessions: [],
        }).flow?.status,
    );

    expect(shown).toEqual(["failed", "waiting"]);
  });

  it.each([
    { sub: { status: "suspended" }, shown: { status: "suspended" } },
    { sub: { status: "waiting" }, shown: { status: "waiting" } },
    { sub: { status: "interrupted" }, shown: { status: "interrupted" } },
    {
      sub: { status: "waiting", failedStop: true },
      shown: { status: "failed" },
    },
    {
      sub: { status: "waiting", paused: true },
      shown: { status: "waiting", paused: true },
    },
    {
      sub: { status: "running", paused: true },
      shown: { status: "running", paused: true },
    },
    { sub: { status: "running" }, shown: { status: "running", paused: false } },
  ] as const)(
    "says what the sub-flow of its current step does: $sub",
    ({ sub, shown }) => {
      const steps = [
        {
          seq: 6,
          stepId: "child",
          round: 0,
          sub: { failedStop: false, paused: false, ...sub },
        },
      ];

      expect(
        rule.of({ runs: [run({ steps })], sessions: [], stepAsks: false }).flow,
      ).toMatchObject({ step: "child", ...shown });
    },
  );

  it("says its flow is paused on this device, and shares it as before with the others", () => {
    const activity = rule.of({
      runs: [run({ status: "waiting", paused: true })],
      stepAsks: false,
      sessions: [],
    });

    expect(activity.flow).toMatchObject({ status: "waiting", paused: true });
    expect(rule.shared(activity).flow).toMatchObject({
      status: "waiting",
      paused: false,
    });
  });

  it("has no flow when the task never ran one, and no step when its run has none current, a finished run counting every step done", () => {
    expect(rule.of({ runs: [], sessions: [], stepAsks: false })).toEqual({
      flow: null,
      sessions: 0,
      working: 0,
      needsInput: 0,
      failed: 0,
      unread: 0,
    });
    expect(
      rule.of({
        runs: [run({ status: "success", currentSeq: null, stepIndex: 0 })],
        stepAsks: false,
        sessions: [],
      }).flow,
    ).toMatchObject({ step: null, round: 0, index: 8, status: "success" });
  });

  it("shares neither the name of a personal flow nor its step, nor whether a session is unread", () => {
    const activity = rule.of({
      runs: [run({ personal: true })],
      sessions: [session("unread"), session("working")],
      stepAsks: false,
    });

    expect(activity.flow).toMatchObject({
      name: "ship",
      personal: true,
      step: "review",
    });
    expect(rule.shared(activity)).toEqual({
      flow: {
        name: null,
        personal: true,
        status: "running",
        step: null,
        round: 1,
        index: 5,
        count: 8,
        paused: false,
      },
      sessions: 2,
      working: 1,
      needsInput: 0,
      failed: 0,
      unread: 0,
    });
  });
});
