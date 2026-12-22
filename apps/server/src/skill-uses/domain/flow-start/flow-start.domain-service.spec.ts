import { describe, expect, it } from "vitest";

import { FlowStartDomainService } from "./flow-start.domain-service";
import type { FlowUse } from "./flow-start.types";

const flowStarts = new FlowStartDomainService();

function use(changes: Partial<FlowUse> = {}): FlowUse {
  return {
    flow: "ship",
    level: "project",
    run: "run-1",
    task: "task-1",
    memberId: "member-alex",
    repo: "shop",
    step: 0,
    steps: 3,
    highestStep: 2,
    at: new Date("2026-12-10T09:00:00.000Z"),
    kind: "skill use",
    ...changes,
  };
}

function at(time: string): Date {
  return new Date(`2026-12-10T${time}:00.000Z`);
}

function reached(uses: FlowUse[]): Record<string, boolean> {
  return Object.fromEntries(
    flowStarts.startsOf(uses).map(({ run, reachedLast }) => [run, reachedLast]),
  );
}

describe("FlowStartDomainService", () => {
  it("finds no run when the flow's first step was never used", () => {
    expect(flowStarts.startsOf([])).toEqual([]);
    expect(flowStarts.startsOf([use({ step: 1 }), use({ step: 2 })])).toEqual(
      [],
    );
  });

  it("counts a run once, from its first use at the first step, however many skills that step used", () => {
    expect(
      flowStarts.startsOf([
        use({ at: at("10:00"), memberId: "member-sam" }),
        use({ at: at("09:00") }),
      ]),
    ).toEqual([
      {
        run: "run-1",
        flow: "ship",
        memberId: "member-alex",
        repo: "shop",
        steps: 3,
        startedAt: at("09:00"),
        reachedLast: false,
      },
    ]);
  });

  it("says a run reached the last step when its task used it later, whatever steps are missing in between", () => {
    expect(
      reached([use(), use({ step: 2, run: "other-session", at: at("11:00") })]),
    ).toEqual({ "run-1": true });
    expect(
      reached([use(), use({ step: 1, run: "other-session", at: at("11:00") })]),
    ).toEqual({ "run-1": false });
  });

  it("gives the last step to the run before it, not to the next run of the same flow in the task", () => {
    expect(
      reached([
        use({ run: "first", at: at("09:00") }),
        use({ run: "first", step: 2, at: at("10:00") }),
        use({ run: "second", at: at("11:00") }),
      ]),
    ).toEqual({ first: true, second: false });
    expect(
      reached([
        use({ run: "second", at: at("11:00") }),
        use({ run: "second", step: 2, at: at("12:00") }),
        use({ run: "first", at: at("09:00") }),
      ]),
    ).toEqual({ first: false, second: true });
  });

  it("keeps apart the tasks, the flows and the levels of a same name", () => {
    expect(
      reached([
        use({ run: "started" }),
        use({ step: 2, task: "task-2", at: at("10:00") }),
        use({ step: 2, flow: "fix", at: at("10:00") }),
        use({ step: 2, level: "organisation", at: at("10:00") }),
      ]),
    ).toEqual({ started: false });
  });

  it("takes the highest step ever seen as the last one when the app did not say how many there are", () => {
    const unknown = { steps: null, highestStep: 1 };
    expect(
      reached([
        use({ ...unknown, run: "reached" }),
        use({ ...unknown, step: 1, run: "later", at: at("10:00") }),
        use({ ...unknown, run: "stopped", task: "task-2" }),
      ]),
    ).toEqual({ reached: true, stopped: false });
  });

  it("says a run of a flow of one step reached its end as it started", () => {
    expect(reached([use({ steps: 1 })])).toEqual({ "run-1": true });
  });

  it("says a run reached its last step when the app shared the start of that step, even with no skill used there", () => {
    const started = { kind: "flow step start", repo: null } as const;
    expect(
      reached([
        use({ run: "first", at: at("09:00") }),
        use({ run: "second", at: at("10:00") }),
        use({ ...started, run: "first", step: 2, at: at("11:00") }),
      ]),
    ).toEqual({ first: true, second: false });
  });

  it("counts a run from the start of its first step, with the first repo its run names", () => {
    const started = { kind: "flow step start" } as const;
    expect(
      flowStarts.startsOf([
        use({ ...started, repo: null, at: at("09:00") }),
        use({ ...started, step: 1, at: at("10:00") }),
        use({ at: at("09:30") }),
      ]),
    ).toEqual([
      {
        run: "run-1",
        flow: "ship",
        memberId: "member-alex",
        repo: "shop",
        steps: 3,
        startedAt: at("09:00"),
        reachedLast: false,
      },
    ]);
  });
});
