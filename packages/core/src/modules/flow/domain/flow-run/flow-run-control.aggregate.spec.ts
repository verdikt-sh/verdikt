import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepEndedWellException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import type {
  FlowSnapshot,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ENDED = new Date("2026-12-01T10:09:00.000Z");
const LATER = new Date("2026-12-01T10:12:00.000Z");

function skill(id: string, args: string | null = null): SnapshotStep {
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
    skill: "implement",
    args,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    outputs: null,
    route: null,
  };
}

function script(id: string): SnapshotStep {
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
    route: null,
    secrets: [],
  };
}

function snapshotOf(steps: SnapshotStep[]): FlowSnapshot {
  return {
    name: "ship",
    argument: "add a button",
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
}

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  return FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot: snapshotOf(steps),
    at: LAUNCHED,
  });
}

function onScript(...after: SnapshotStep[]): FlowRunAggregate {
  const run = launched(skill("plan"), script("check"), ...after);
  run.advance({ fromSeq: 0, nextSessionId: null, at: HANDED });
  run.saved();
  return run;
}

function failedOnScript(...after: SnapshotStep[]): FlowRunAggregate {
  const run = onScript(...after);
  run.scriptEnded({
    seq: 1,
    status: "failed",
    nextSessionId: null,
    outputs: { half: "done" },
    at: ENDED,
  });
  run.saved();
  return run;
}

describe("FlowRunAggregate, when a step fails or the app stops", () => {
  it("stops on a script step that fails: the step fails, the run waits on a failed stop, and nothing finishes", () => {
    const run = onScript(skill("ship"));

    const ended = run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: "session-2",
      outputs: {},
      at: ENDED,
    });

    expect(ended).toEqual({ kind: "held" });
    expect(run.status).toBe("waiting");
    expect(run.endedAt).toBeNull();
    expect(run.stepAt(1)).toMatchObject({ status: "failed", endedAt: ENDED });
    expect(run.path().stop()).toEqual({ kind: "failed" });
  });

  it("stops the same way on a script that could not run", () => {
    const run = onScript();

    run.scriptEnded({
      seq: 1,
      status: "error",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "failed" });
  });

  it("retries a failed step in the same step run, which runs again", () => {
    const run = failedOnScript(skill("ship"));

    const again = run.rerun({ seq: 1, sessionId: null, at: LATER });

    expect(again?.seq).toBe(1);
    expect(run.status).toBe("running");
    expect(run.stepAt(1)).toMatchObject({ status: "running", endedAt: null });
    expect(run.steps).toHaveLength(2);
  });

  it("skips a failed step: its outputs are emptied, it reads Skipped, and the step below it starts", () => {
    const run = failedOnScript(skill("ship"));

    const gone = run.skip({ seq: 1, nextSessionId: "session-2", at: LATER });

    expect(gone).toMatchObject({ kind: "next" });
    expect(run.stepAt(1)).toMatchObject({
      status: "canceled",
      outputs: {},
      endedAt: LATER,
    });
    expect(run.stepAt(2)).toMatchObject({
      stepId: "ship",
      sessionId: "session-2",
      status: "running",
    });
    expect(run.status).toBe("running");
    expect(run.path().statuses()).toEqual(["success", "skipped", "running"]);
  });

  it("ends the run well when the step it skips is its last", () => {
    const run = failedOnScript();

    expect(run.skip({ seq: 1, nextSessionId: null, at: LATER })).toEqual({
      kind: "over",
      status: "success",
    });
    expect(run.status).toBe("success");
    expect(run.stepAt(1)?.status).toBe("canceled");
  });

  it("refuses to skip a step that runs or a step that only waits for Next", () => {
    const running = onScript(skill("ship"));
    const waiting = launched(skill("plan"), skill("ship"));
    waiting.replyEnded({ seq: 0, marker: false, at: HANDED });

    expect(running.skip({ seq: 1, nextSessionId: null, at: LATER })).toBeNull();
    expect(waiting.skip({ seq: 0, nextSessionId: null, at: LATER })).toBeNull();
  });

  it("stops a step that needs the outputs of a skipped step, which can only be skipped", () => {
    const run = failedOnScript(skill("ship", "${{ steps.check.outputs.url }}"));

    const gone = run.skip({ seq: 1, nextSessionId: "session-2", at: LATER });

    expect(gone).toEqual({ kind: "held" });
    expect(run.stepAt(2)).toMatchObject({
      stepId: "ship",
      sessionId: null,
      status: "failed",
    });
    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "needs", steps: ["check"] });
    expect(run.path().statuses().at(-1)).toBe("waiting");
    expect(run.shownStatusOf(2)).toBe("waiting");
    expect(run.shownStatusOf(0)).toBe("success");
    expect(run.rerun({ seq: 2, sessionId: "session-3", at: LATER })).toBeNull();
    expect(run.skip({ seq: 2, nextSessionId: null, at: LATER })).toEqual({
      kind: "over",
      status: "success",
    });
  });

  it("stops for a skipped step even when the loop of the step that needs it reached its limit", () => {
    const deploy: SnapshotStep = {
      id: "ship",
      kind: "ask",
      notify: null,
      foreach: null,
      question: "Ship ${{ steps.check.outputs.url }}?",
      fields: [],
      transition: "goes-on",
      outputs: null,
      route: {
        answer: null,
        max: 1,
        next: {
          kind: "table",
          edges: [
            { answer: "ok", to: { kind: "below" } },
            { answer: "failed", to: { kind: "step", id: "plan" } },
          ],
        },
      },
    };
    const run = onScript(deploy);
    const ended = { nextSessionId: null, outputs: {}, at: ENDED };
    run.scriptEnded({ ...ended, seq: 1, status: "success" });
    run.answered({
      seq: 2,
      answer: "failed",
      fields: {},
      answerer: {
        kind: "person",
        by: null,
        via: null,
        note: null,
        script: null,
      },
      nextSessionId: "session-3",
      at: ENDED,
    });
    run.advance({ fromSeq: 3, nextSessionId: null, at: ENDED });
    run.scriptEnded({ ...ended, seq: 4, status: "failed" });

    run.skip({ seq: 4, nextSessionId: null, at: LATER });

    expect(run.currentStep()).toMatchObject({ seq: 5, status: "failed" });
    expect(run.path().stop()).toEqual({ kind: "needs", steps: ["check"] });
  });

  it("marks a script step left running by an app that stopped as interrupted, and never runs it again by itself", () => {
    const run = onScript(skill("ship"));

    expect(run.interrupt(ENDED)).toBe(true);

    expect(run.status).toBe("interrupted");
    expect(run.endedAt).toBeNull();
    expect(run.stepAt(1)?.status).toBe("interrupted");
  });

  it("retries or skips an interrupted step", () => {
    const retried = onScript(skill("ship"));
    retried.interrupt(ENDED);
    const skipped = onScript(skill("ship"));
    skipped.interrupt(ENDED);

    expect(retried.rerun({ seq: 1, sessionId: null, at: LATER })?.seq).toBe(1);
    expect(retried.status).toBe("running");
    expect(
      skipped.skip({ seq: 1, nextSessionId: "session-2", at: LATER }),
    ).toMatchObject({ kind: "next" });
    expect(skipped.stepAt(1)?.status).toBe("canceled");
  });

  it("runs the step a run waits on again, in a new session, without moving the flow", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.replyEnded({ seq: 0, marker: false, at: HANDED });

    const again = run.rerun({ seq: 0, sessionId: "session-1", at: LATER });

    expect(again).toMatchObject({ seq: 0, sessionId: "session-1" });
    expect(run.steps).toHaveLength(1);
    expect(run.status).toBe("running");
  });
});

function routed<Step extends SnapshotStep>(step: Step, route: StepRoute): Step {
  return { ...step, route };
}

describe("FlowRunAggregate, a step skipped", () => {
  const TO_SHIP = { kind: "step", id: "ship" } as const;

  it("follows the jump of its next: instead of the step below", () => {
    const run = launched(
      routed(script("check"), {
        answer: null,
        max: null,
        next: { kind: "jump", to: TO_SHIP },
      }),
      script("fix"),
      script("ship"),
    );
    run.interrupt(ENDED);

    run.skip({ seq: 0, nextSessionId: null, at: LATER });

    expect(run.currentStep()?.stepId).toBe("ship");
  });

  function onBranch(): FlowRunAggregate {
    const run = launched(
      routed(script("check"), {
        answer: null,
        max: null,
        next: {
          kind: "table",
          edges: [
            { answer: "ok", to: TO_SHIP },
            { answer: "stuck", to: TO_SHIP },
            { answer: "bad", to: { kind: "step", id: "fix" } },
            { answer: "none", to: { kind: "end" } },
          ],
        },
      }),
      script("fix"),
      script("ship"),
    );
    run.interrupt(ENDED);
    return run;
  }

  it("asks where to go when its next: depends on its answer, and goes there", () => {
    const run = onBranch();

    expect(run.skip({ seq: 0, nextSessionId: null, at: LATER })).toBeNull();
    expect(run.stepAt(0)?.status).toBe("interrupted");
    expect(run.skipTargetsAt(0)).toEqual([
      { to: "ship", answers: ["ok", "stuck"] },
      { to: "fix", answers: ["bad"] },
      { to: "end", answers: ["none"] },
    ]);

    run.skip({ seq: 0, to: "ship", nextSessionId: null, at: LATER });

    expect(run.currentStep()?.stepId).toBe("ship");
    expect(run.stepAt(0)?.skippedTo).toBe("ship");
  });

  it("ends the run when the end is chosen, and refuses a place its next: does not name", () => {
    expect(
      onBranch().skip({ seq: 0, to: "check", nextSessionId: null, at: LATER }),
    ).toBeNull();
    expect(
      onBranch().skip({ seq: 0, to: "end", nextSessionId: null, at: LATER }),
    ).toEqual({ kind: "over", status: "success" });
  });

  it("goes without asking when every answer leads to one step", () => {
    const run = launched(
      routed(script("check"), {
        answer: null,
        max: null,
        next: {
          kind: "table",
          edges: [
            { answer: "ok", to: TO_SHIP },
            { answer: "bad", to: TO_SHIP },
          ],
        },
      }),
      script("fix"),
      script("ship"),
    );
    run.interrupt(ENDED);

    run.skip({ seq: 0, nextSessionId: null, at: LATER });

    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("stays paused, and goes where the skip leads on Resume", () => {
    const run = onBranch();
    run.pause(LATER);

    expect(
      run.skip({ seq: 0, to: "ship", nextSessionId: null, at: LATER }),
    ).toEqual({ kind: "held" });
    expect(run.isPaused()).toBe(true);
    expect(run.currentStep()?.stepId).toBe("check");
    expect(run.path().stop()).toEqual({ kind: "paused" });

    run.resume({ nextSessionId: null, at: LATER });

    expect(run.currentStep()?.stepId).toBe("ship");
    expect(run.status).toBe("running");
  });
});

describe("FlowRunAggregate, the attempts of a step", () => {
  it("keeps the attempt before a Retry, with its session, its end and its exit", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.exited({
      sessionId: "session-0",
      exit: { code: 1, signal: null },
      at: HANDED,
    });
    run.sessionEnded({ seq: 0, reason: "claude stopped", at: HANDED });

    run.rerun({ seq: 0, sessionId: "session-1", at: LATER });

    expect(run.stepAt(0)).toMatchObject({
      attempt: 1,
      sessionId: "session-1",
      startedAt: LAUNCHED,
      lastStartedAt: LATER,
      exit: null,
      failure: null,
    });
    expect(run.stepAt(0)?.earlier).toEqual([
      {
        attempt: 0,
        sessionId: "session-0",
        status: "failed",
        failure: "claude stopped",
        exit: { code: 1, signal: null },
        startedAt: LAUNCHED,
        endedAt: HANDED,
      },
    ]);
  });

  it("gives its exit to the attempt whose session ended after a Retry", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.interrupt(HANDED);
    run.rerun({ seq: 0, sessionId: "session-1", at: LATER });

    run.exited({
      sessionId: "session-0",
      exit: { code: 143, signal: null },
      at: LATER,
    });

    expect(run.stepAt(0)?.earlier[0]?.exit).toEqual({
      code: 143,
      signal: null,
    });
    expect(run.stepAt(0)?.exit).toBeNull();
  });

  it("knows the session of an earlier attempt, which no longer plays the step", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.interrupt(HANDED);
    run.rerun({ seq: 0, sessionId: "session-1", at: LATER });

    expect(run.runs().playedIn("session-0")?.seq).toBe(0);
    expect(run.runs().stepOf("session-0")).toBeNull();
    expect(run.playedBy("session-0")).toBeNull();
    expect(run.isPast("session-0")).toBe(true);
    expect(run.runs().sessionIds()).toEqual(["session-0", "session-1"]);
  });
});

describe("FlowRunAggregate, an interrupted step continued", () => {
  it("goes on in the same session, as the same attempt", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.interrupt(HANDED);

    expect(run.continues({ seq: 0, at: LATER })).toMatchObject([{ seq: 0 }]);

    expect(run.stepAt(0)).toMatchObject({
      status: "running",
      sessionId: "session-0",
      attempt: 0,
    });
    expect(run.status).toBe("running");
  });

  it("is refused for a script, and for a step that failed", () => {
    const run = onScript();
    run.interrupt(ENDED);
    const failed = launched(skill("plan"));
    failed.sessionEnded({ seq: 0, reason: "claude stopped", at: ENDED });

    expect(run.continues({ seq: 1, at: LATER })).toBeNull();
    expect(failed.continues({ seq: 0, at: LATER })).toBeNull();
  });
});

describe("FlowRunAggregate, restarted from a step", () => {
  it("replays a played step and the steps after it in a new round, keeping the old step runs and their outputs", () => {
    const run = failedOnScript(skill("ship"));

    const gone = run.restart({
      index: 0,
      args: null,
      nextSessionId: "session-5",
      at: LATER,
    });

    expect(gone).toMatchObject({ kind: "next" });
    expect(run.status).toBe("running");
    expect(
      run.steps.map(({ stepId, round, status }) => ({
        stepId,
        round,
        status,
      })),
    ).toEqual([
      { stepId: "plan", round: 0, status: "success" },
      { stepId: "check", round: 0, status: "failed" },
      { stepId: "plan", round: 1, status: "running" },
    ]);
    expect(run.stepAt(1)?.outputs).toEqual({ half: "done" });
    expect(run.stepAt(2)?.sessionId).toBe("session-5");
  });

  it("replays a skill step with the input it is given instead of its own", () => {
    const run = failedOnScript();

    run.restart({
      index: 0,
      args: "try the other fix",
      nextSessionId: "session-5",
      at: LATER,
    });

    expect(run.stepAt(2)?.args).toBe("try the other fix");
    expect(run.stepAt(0)?.args).toBeNull();
  });

  it("reopens a run that is over", () => {
    const run = launched(skill("plan"));
    run.replyEnded({ seq: 0, marker: true, at: ENDED });
    expect(run.status).toBe("success");

    run.restart({ index: 0, args: null, nextSessionId: "s", at: LATER });

    expect(run.status).toBe("running");
    expect(run.endedAt).toBeNull();
  });

  it("is refused while a step runs, and from a step the run never played", () => {
    const running = onScript(skill("ship"));
    const failed = failedOnScript(skill("ship"));

    expect(
      running.restart({ index: 0, args: null, nextSessionId: null, at: LATER }),
    ).toBeNull();
    expect(
      failed.restart({ index: 2, args: null, nextSessionId: null, at: LATER }),
    ).toBeNull();
  });

  it("ends a step left unfinished, waiting or interrupted, as canceled", () => {
    const run = onScript(skill("ship"));
    run.interrupt(ENDED);

    run.restart({ index: 1, args: null, nextSessionId: null, at: LATER });

    expect(run.stepAt(1)).toMatchObject({ status: "canceled", endedAt: LATER });
    expect(run.stepAt(2)).toMatchObject({ stepId: "check", round: 1 });
  });
});

describe("FlowRunAggregate, paused or stopped", () => {
  it("pauses before its next step: the step that runs ends, and the run waits on a paused stop", () => {
    const run = onScript(skill("ship"));

    expect(run.pause(ENDED)).toBe(true);
    expect(run.status).toBe("running");
    const ended = run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: "session-2",
      outputs: {},
      at: ENDED,
    });

    expect(ended).toEqual({ kind: "held" });
    expect(run.steps).toHaveLength(2);
    expect(run.status).toBe("waiting");
    expect(run.path().stop()).toEqual({ kind: "paused" });
    expect(run.isPaused()).toBe(true);
  });

  it("refuses to rerun a step that ended well, and changes nothing", () => {
    const run = onScript(skill("ship"));
    run.pause(ENDED);
    run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });
    run.saved();

    expect(() => run.rerun({ seq: 1, sessionId: null, at: LATER })).toThrow(
      FlowStepEndedWellException,
    );

    expect(run.stepAt(1)).toMatchObject({
      status: "success",
      attempt: 0,
      earlier: [],
    });
    expect(run.status).toBe("waiting");
    expect(run.resume({ nextSessionId: "session-2", at: LATER })).toMatchObject(
      { kind: "next", step: { stepId: "ship" } },
    );
  });

  it("reruns a step that failed on a paused run", () => {
    const run = onScript(skill("ship"));
    run.pause(ENDED);
    run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.rerun({ seq: 1, sessionId: null, at: LATER })).toMatchObject({
      seq: 1,
      status: "running",
    });
  });

  it("goes on with its next step once resumed", () => {
    const run = onScript(skill("ship"));
    run.pause(ENDED);
    run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    const resumed = run.resume({ nextSessionId: "session-2", at: LATER });

    expect(resumed).toMatchObject({ kind: "next" });
    expect(run.stepAt(2)).toMatchObject({ stepId: "ship", status: "running" });
    expect(run.isPaused()).toBe(false);
  });

  it("only resumes a paused run, and a paused run that has not stopped yet just goes on", () => {
    const run = onScript(skill("ship"));

    expect(run.resume({ nextSessionId: null, at: LATER })).toBeNull();
    run.pause(ENDED);
    expect(run.resume({ nextSessionId: null, at: LATER })).toEqual({
      kind: "held",
    });
    expect(run.isPaused()).toBe(false);
    expect(run.status).toBe("running");
  });

  it("finishes the last step without a paused stop: pause only holds a next step", () => {
    const run = onScript();
    run.pause(ENDED);

    run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.status).toBe("success");
  });

  it("stops: the step that runs is canceled, the run ends canceled", () => {
    const run = onScript(skill("ship"));

    expect(run.cancel(LATER)).toBe(true);

    expect(run.status).toBe("canceled");
    expect(run.endedAt).toEqual(LATER);
    expect(run.stepAt(1)).toMatchObject({ status: "canceled", endedAt: LATER });
    expect(run.cancel(LATER)).toBe(false);
  });

  it("is no longer paused once stopped", () => {
    const run = onScript(skill("ship"));
    run.pause(ENDED);

    run.cancel(LATER);

    expect(run.isPaused()).toBe(false);
  });

  it("never leaves its end: no late answer of a step moves a stopped run again", () => {
    const run = onScript(skill("ship"));
    run.cancel(LATER);

    expect(run.takeBack(1, LATER)).toBe(false);
    expect(run.workStarted({ seq: 1, at: LATER })).toBe(false);
    expect(run.resume({ nextSessionId: "session-2", at: LATER })).toBeNull();
    expect(
      run.scriptEnded({
        seq: 1,
        status: "success",
        nextSessionId: "session-2",
        outputs: {},
        at: LATER,
      }),
    ).toEqual({ kind: "ignored" });
    expect(run.status).toBe("canceled");
    expect(run.stepAt(1)?.status).toBe("canceled");
  });

  it("reads a step canceled by Stop as canceled, not as skipped, once the run is restarted", () => {
    const run = onScript(skill("ship"));
    run.cancel(LATER);

    run.restart({ index: 0, args: null, nextSessionId: "s", at: LATER });

    expect(run.path().statuses()).toEqual(["running", "canceled", null]);
  });

  it("keeps the result of a step that already ended when it stops", () => {
    const run = failedOnScript(skill("ship"));

    run.cancel(LATER);

    expect(run.stepAt(1)?.status).toBe("failed");
    expect(run.status).toBe("canceled");
  });
});

describe("FlowRunAggregate, the ends it tells once saved", () => {
  it("tells nothing when a step ends and the next one starts", () => {
    const run = launched(skill("plan"), script("check"));

    run.advance({ fromSeq: 0, nextSessionId: null, at: HANDED });

    expect(run.endsToTell()).toEqual([]);
  });

  it("tells a step that failed and holds the run, once", () => {
    const run = onScript(skill("ship"));

    run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: "session-2",
      outputs: {},
      at: ENDED,
    });

    expect(run.endsToTell()).toEqual([
      new FlowStepFailedEvent({
        runId: "run-1",
        taskId: "task-1",
        seq: 1,
        flow: "ship",
        step: "check",
        failure: run.stepAt(1)?.failure ?? null,
        limit: null,
      }),
    ]);
    run.saved();
    expect(run.endsToTell()).toEqual([]);
  });

  it("tells the end of a run that finished, and not the step that finished it", () => {
    const run = onScript();

    run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.endsToTell()).toEqual([
      new FlowRunEndedEvent({
        runId: "run-1",
        taskId: "task-1",
        seq: 1,
        flow: "ship",
        status: "success",
        at: ENDED,
      }),
    ]);
  });

  it("tells nothing of a run the user stopped", () => {
    const run = onScript();

    run.cancel(ENDED);

    expect(run.endsToTell()).toEqual([]);
  });

  it("tells nothing of the end of a child run, whose step in the parent goes on", () => {
    const run = FlowRunAggregate.start({
      id: "child-1",
      taskId: "task-1",
      parent: { runId: "run-1", seq: 2 },
      sessionId: null,
      ref: { level: "project", repoPath: "/code/platform", name: "check" },
      source: { kind: "working-tree" },
      snapshot: snapshotOf([script("check")]),
      at: LAUNCHED,
    });

    run.scriptEnded({
      seq: 0,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.status).toBe("success");
    expect(run.endsToTell()).toEqual([]);
  });
});

describe("FlowRunAggregate, a step that cannot go on", () => {
  const reason = "Its session ended before the step did (exit code 1).";

  it("fails the running step whose session ended, says why, and holds the run", () => {
    const run = launched(skill("plan"), skill("ship"));

    expect(run.sessionEnded({ seq: 0, reason, at: ENDED })).toBe(true);

    expect(run.status).toBe("waiting");
    expect(run.stepAt(0)).toMatchObject({ status: "failed", failure: reason });
    expect(run.path().stop()).toEqual({ kind: "failed" });
    expect(run.rerun({ seq: 0, sessionId: "again", at: LATER })).toMatchObject({
      status: "running",
      failure: null,
    });
  });

  it("leaves a step that waits for the user as it is when its session ends", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.replyEnded({ seq: 0, marker: false, at: HANDED });

    expect(run.sessionEnded({ seq: 0, reason, at: ENDED })).toBe(false);

    expect(run.stepAt(0)).toMatchObject({ status: "waiting", failure: null });
  });

  it("ignores the end of the session of a step the run left, or of a run that is over", () => {
    const moved = onScript(skill("ship"));
    const stopped = launched(skill("plan"), skill("ship"));
    stopped.cancel(ENDED);

    expect(moved.sessionEnded({ seq: 0, reason, at: LATER })).toBe(false);
    expect(stopped.sessionEnded({ seq: 0, reason, at: LATER })).toBe(false);
    expect(stopped.status).toBe("canceled");
  });

  it("fails a step the engine could not start, which then holds no session", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.advance({ fromSeq: 0, nextSessionId: "session-2", at: HANDED });

    expect(run.startFailed({ seq: 1, reason, at: ENDED })).toBe(true);

    expect(run.stepAt(1)).toMatchObject({
      status: "failed",
      failure: reason,
      sessionId: null,
    });
    expect(run.endsToTell()).toEqual([
      expect.objectContaining({
        props: expect.objectContaining({ seq: 1, failure: reason }),
      }),
    ]);
  });

  it("says why a script step failed when the engine knows it", () => {
    const run = onScript(skill("ship"));

    run.scriptEnded({
      seq: 1,
      status: "error",
      failure: reason,
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(run.stepAt(1)).toMatchObject({ status: "failed", failure: reason });
  });
});
