import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  RouteEdge,
  RouteTarget,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T10:05:00.000Z");

const BELOW: RouteTarget = { kind: "below" };
const END: RouteTarget = { kind: "end" };

function to(id: string): RouteTarget {
  return { kind: "step", id };
}

function table(
  edges: Record<string, RouteTarget>,
  { max = null, answer = null }: Partial<Omit<StepRoute, "next">> = {},
): StepRoute {
  return {
    answer,
    max,
    next: {
      kind: "table",
      edges: Object.entries(edges).map(([answered, target]): RouteEdge => ({
        answer: answered,
        to: target,
      })),
    },
  };
}

function jump(target: RouteTarget, max: number | null = null): StepRoute {
  return { answer: null, max, next: { kind: "jump", to: target } };
}

function skill(id: string, route: StepRoute | null = null): SnapshotStep {
  return {
    kind: "skill",
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    skill: id,
    args: null,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    outputs: null,
    route,
  };
}

function script(id: string, route: StepRoute | null = null): SnapshotStep {
  return {
    kind: "script",
    notify: null,
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root: "/code/platform",
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content: "exit 0\n",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route,
    secrets: [],
  };
}

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "ship",
    argument: "NW-482",
    argumentSecret: false,
    labels: [],
    inputs: [],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: steps[0]?.kind === "skill" ? "session-0" : null,
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

let minutes = 0;

function tick(): Date {
  minutes += 1;
  return new Date(LATER.getTime() + minutes * 60_000);
}

function current(run: FlowRunAggregate): number {
  return run.currentStep()?.seq ?? -1;
}

function handsOver(run: FlowRunAggregate): void {
  run.advance({
    fromSeq: current(run),
    nextSessionId: `session-${String(current(run) + 1)}`,
    at: tick(),
  });
}

function scriptEnds(
  run: FlowRunAggregate,
  {
    status,
    outputs = {},
  }: {
    status: "success" | "failed" | "error";
    outputs?: Record<string, string>;
  },
) {
  return run.scriptEnded({
    seq: current(run),
    status,
    outputs,
    nextSessionId: `session-${String(current(run) + 1)}`,
    at: tick(),
  });
}

function path(run: FlowRunAggregate): string[] {
  return run.steps.map(({ stepId }) => stepId);
}

const CHECKED = [
  skill("implement"),
  script("check", table({ pass: BELOW, fail: to("implement") }, { max: 2 })),
  skill("ship"),
];

describe("FlowRunAggregate, its routes", () => {
  it("goes on to the step below, as today, when a step has no next:", () => {
    const run = launched(skill("a"), script("b"), skill("c"));

    handsOver(run);
    scriptEnds(run, { status: "success" });

    expect(path(run)).toEqual(["a", "b", "c"]);
    expect(run.steps.map(({ round }) => round)).toEqual([0, 0, 0]);
    expect(run.currentStep()?.sessionId).toBe("session-2");
  });

  it("follows the row of its next: table that the step's outcome output names", () => {
    const run = launched(...CHECKED);

    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "pass" } });

    expect(path(run)).toEqual(["implement", "check", "ship"]);
  });

  it("tells the step that failed at the limit with where it went back to, and how often", () => {
    const run = launched(
      skill("implement"),
      script(
        "check",
        table({ pass: BELOW, fail: to("implement") }, { max: 1 }),
      ),
    );
    handsOver(run);
    scriptEnds(run, { status: "failed", outputs: { outcome: "fail" } });
    run.saved();
    handsOver(run);
    scriptEnds(run, { status: "failed", outputs: { outcome: "fail" } });

    expect(run.path().stop()).toMatchObject({ kind: "limit" });
    expect(run.endsToTell()).toMatchObject([
      { props: { step: "check", limit: { max: 1, target: "implement" } } },
    ]);
  });

  it("goes back at most max: times, then holds the run saying the limit was reached, and one more round re-enters once", () => {
    const run = launched(...CHECKED);

    for (const _ of [1, 2]) {
      handsOver(run);
      expect(
        scriptEnds(run, { status: "success", outputs: { outcome: "fail" } })
          .kind,
      ).toBe("next");
    }
    handsOver(run);
    const end = scriptEnds(run, {
      status: "success",
      outputs: { outcome: "fail" },
    });

    expect(end.kind).toBe("held");
    expect(path(run)).toEqual([
      "implement",
      "check",
      "implement",
      "check",
      "implement",
      "check",
    ]);
    expect(run.status).toBe("waiting");
    expect(run.currentStep()?.status).toBe("success");
    expect(run.path().stop()).toEqual({
      kind: "limit",
      max: 2,
      target: "implement",
    });
    expect(run.path().routeAfter(5)).toBeNull();

    const again = run.oneMoreRound({
      seq: 5,
      nextSessionId: "session-6",
      at: LATER,
    });

    expect(again?.stepId).toBe("implement");
    expect(again?.round).toBe(3);
    expect(again?.sessionId).toBe("session-6");
    expect(run.status).toBe("running");
    expect(run.path().stop()).toBeNull();
    handsOver(run);
    expect(
      scriptEnds(run, { status: "success", outputs: { outcome: "fail" } }).kind,
    ).toBe("held");
  });

  it("counts the rounds of each step", () => {
    const run = launched(...CHECKED);

    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "fail" } });

    expect(run.steps.map(({ round }) => round)).toEqual([0, 0, 1]);
  });

  it("resets the count of a loop entered again from outside it", () => {
    const run = launched(
      skill("plan"),
      skill("implement"),
      script(
        "check",
        table({ pass: BELOW, fail: to("implement") }, { max: 1 }),
      ),
      script("review", table({ redo: to("plan"), done: END }, { max: 3 })),
    );

    handsOver(run);
    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "fail" } });
    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "pass" } });
    scriptEnds(run, { status: "success", outputs: { outcome: "redo" } });
    handsOver(run);
    handsOver(run);
    expect(
      scriptEnds(run, { status: "success", outputs: { outcome: "fail" } }).kind,
    ).toBe("next");
    handsOver(run);
    expect(
      scriptEnds(run, { status: "success", outputs: { outcome: "fail" } }).kind,
    ).toBe("held");

    expect(run.path().stop()).toEqual({
      kind: "limit",
      max: 1,
      target: "implement",
    });
  });

  it("holds the run on an answer its next: table does not list, with the answer, and reruns the step", () => {
    const run = launched(...CHECKED);
    handsOver(run);

    expect(
      scriptEnds(run, { status: "success", outputs: { outcome: "maybe" } })
        .kind,
    ).toBe("held");

    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "answer", answer: "maybe" });
    expect(run.heldFor(1)).toEqual([]);
    expect(run.rerun({ seq: 1, sessionId: null, at: LATER })?.seq).toBe(1);
    expect(run.status).toBe("running");
    expect(run.path().stop()).toBeNull();
  });

  it("answers with ok or failed from the exit code, so on_fail's table goes to its step on a failure", () => {
    const onFail = table(
      { ok: BELOW, failed: to("fix") },
      {
        max: 2,
      },
    );
    const failing = launched(
      script("check", onFail),
      skill("ship", jump(END)),
      skill("fix", jump(to("check"), 2)),
    );
    const passing = launched(
      script("check", onFail),
      skill("ship", jump(END)),
      skill("fix", jump(to("check"), 2)),
    );

    scriptEnds(failing, { status: "failed" });
    scriptEnds(passing, { status: "success" });

    expect(path(failing)).toEqual(["check", "fix"]);
    expect(failing.status).toBe("running");
    expect(path(passing)).toEqual(["check", "ship"]);
  });

  it("stops the run on a failed script with no next: table, and on a script error whatever its route", () => {
    const jumped = launched(script("check", jump(to("ship"))), skill("ship"));
    const crashed = launched(
      script("check", table({ ok: BELOW, failed: END })),
      skill("ship"),
    );

    expect(scriptEnds(jumped, { status: "failed" })).toEqual({ kind: "held" });
    expect(scriptEnds(crashed, { status: "error" })).toEqual({ kind: "held" });
    expect(jumped.path().stop()).toEqual({ kind: "failed" });
    expect(crashed.path().stop()).toEqual({ kind: "failed" });
  });

  it("reads the answer from the output answer: names, on a skill step too", () => {
    const run = launched(
      skill("implement"),
      skill(
        "review",
        table(
          { approve: BELOW, rework: to("implement") },
          { max: 1, answer: { step: "review", key: "verdict" } },
        ),
      ),
      skill("ship"),
    );
    handsOver(run);
    run.recordOutput({
      seq: 1,
      output: { key: "verdict", value: "rework" },
      at: LATER,
    });

    expect(run.path().routeAfter(1)).toEqual({ kind: "step", index: 0 });
    handsOver(run);

    expect(path(run)).toEqual(["implement", "review", "implement"]);
  });

  it("ends the run at end, the steps below it skipped", () => {
    const run = launched(
      script("check", jump(END)),
      skill("ship"),
      skill("announce"),
    );

    expect(scriptEnds(run, { status: "success" })).toEqual({
      kind: "over",
      status: "success",
    });
    expect(run.path().statuses()).toEqual(["success", "skipped", "skipped"]);
  });

  it("finishes a skill step that goes to end once its reply ends, as a last step does", () => {
    const run = launched(skill("ship", jump(END)), skill("announce"));

    expect(run.path().routeAfter(0)).toEqual({ kind: "end" });
    handsOver(run);
    expect(run.steps).toHaveLength(1);
    run.replyEnded({ seq: 0, marker: true, at: LATER });

    expect(run.status).toBe("success");
  });

  it("reads skipped for a step jumped over, its last play's status for a step played, and nothing for a step to come", () => {
    const run = launched(
      skill("a", jump(to("c"))),
      skill("b"),
      skill("c"),
      skill("d"),
    );

    handsOver(run);

    expect(path(run)).toEqual(["a", "c"]);
    expect(run.path().statuses()).toEqual([
      "success",
      "skipped",
      "running",
      null,
    ]);
    expect(run.path().indexAt(1)).toBe(2);
    expect(run.path().snapshotStep(1)?.id).toBe("c");
  });

  it("reads a step jumped over as to come again once the run goes back above it", () => {
    const run = launched(
      skill("a", jump(to("c"))),
      skill("b"),
      skill("c", jump(to("a"), 1)),
    );

    handsOver(run);
    handsOver(run);

    expect(path(run)).toEqual(["a", "c", "a"]);
    expect(run.path().statuses()).toEqual(["running", null, "success"]);
  });

  it("refuses the place or the play of a step the run has not played", () => {
    const run = launched(skill("a"), skill("b"));

    expect(run.path().placeOf(0)).toBe(0);
    expect(() => run.path().placeOf(1)).toThrow(ArgumentOutOfRangeException);
    expect(() => run.path().playAt(1)).toThrow(ArgumentOutOfRangeException);
  });

  it("hands the outputs of a step's last round to the steps after it", () => {
    const run = launched(...CHECKED);
    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "fail" } });
    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "pass" } });

    expect(run.runs().outputsBefore(current(run))).toEqual({
      implement: { outputs: {} },
      check: { outputs: { outcome: "pass" } },
    });
  });

  it("reads the answer that routed each finished step run, and none for a step without a route or a step run still running", () => {
    const run = launched(...CHECKED);

    handsOver(run);
    scriptEnds(run, { status: "success", outputs: { outcome: "fail" } });
    handsOver(run);
    scriptEnds(run, { status: "failed" });

    expect(run.steps.map(({ seq }) => run.path().answerAt(seq))).toEqual([
      null,
      "fail",
      null,
      "failed",
    ]);
  });

  it("reads the answer of a jump as none, since no answer chose it", () => {
    const run = launched(skill("a"), script("b", jump(to("a"), 1)), skill("c"));

    handsOver(run);
    scriptEnds(run, { status: "success" });

    expect(run.path().answerAt(1)).toBeNull();
  });
});
