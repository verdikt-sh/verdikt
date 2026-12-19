import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotStep,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ENDED = new Date("2026-12-01T10:09:00.000Z");

function snapshotOf(...transitions: Transition[]): FlowSnapshot {
  return {
    name: "ship",
    argument: "add a button",
    inputs: [],
    steps: transitions.map((transition, index) => ({
      kind: "skill",
      confirm: false,
      foreach: null,
      id: `step-${String(index)}`,
      skill: "implement",
      args: null,
      transition,
      model: "opus",
      effort: "high",
      session: "new",
      outputs: null,
      route: null,
    })),
    launch: null,
  };
}

function launched(...transitions: Transition[]): FlowRunAggregate {
  return FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot: snapshotOf(...transitions),
    at: LAUNCHED,
  });
}

const SCRIPT: SnapshotStep = {
  kind: "script",
  confirm: false,
  foreach: null,
  id: "check",
  script: {
    level: "project",
    root: "/code/platform",
    path: "scripts/check.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  outputs: null,
  route: null,
  secrets: [],
};

function scripted(...after: Transition[]): FlowRunAggregate {
  const skills = snapshotOf("goes-on", ...after).steps;
  const [first, ...rest] = skills;
  return FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot: {
      ...snapshotOf(),
      steps: first === undefined ? [SCRIPT] : [first, SCRIPT, ...rest],
    },
    at: LAUNCHED,
  });
}

function onScript(...after: Transition[]): FlowRunAggregate {
  const run = scripted(...after);
  run.advance({ fromSeq: 0, nextSessionId: null, at: HANDED });
  run.saved();
  return run;
}

function stepsOf(run: FlowRunAggregate) {
  return run.steps.map((step) => ({
    seq: step.seq,
    stepId: step.stepId,
    sessionId: step.sessionId,
    status: step.status,
    endedAt: step.endedAt,
  }));
}

function eventsOf(run: FlowRunAggregate) {
  return run.pendingEvents.map(({ seq, content: { type, payload } }) => ({
    seq,
    type,
    payload,
  }));
}

describe("FlowRunAggregate", () => {
  it("starts running on its first step, in the launching session, and records the step's start", () => {
    const run = launched("goes-on", "waits");

    expect(run.status).toBe("running");
    expect(run.startedAt).toEqual(LAUNCHED);
    expect(stepsOf(run)).toEqual([
      {
        seq: 0,
        stepId: "step-0",
        sessionId: "session-0",
        status: "running",
        endedAt: null,
      },
    ]);
    expect(eventsOf(run)).toEqual([
      {
        seq: 0,
        type: "step-start",
        payload: { stepId: "step-0", round: 0, sessionId: "session-0" },
      },
    ]);
  });

  it("hands over: ends the step in success and starts the next one running in its new session", () => {
    const run = launched("goes-on", "waits");
    run.saved();

    const next = run.advance({
      fromSeq: 0,
      nextSessionId: "session-1",
      at: HANDED,
    });

    expect(next?.seq).toBe(1);
    expect(run.status).toBe("running");
    expect(stepsOf(run)).toEqual([
      {
        seq: 0,
        stepId: "step-0",
        sessionId: "session-0",
        status: "success",
        endedAt: HANDED,
      },
      {
        seq: 1,
        stepId: "step-1",
        sessionId: "session-1",
        status: "running",
        endedAt: null,
      },
    ]);
    expect(eventsOf(run)).toEqual([
      { seq: 0, type: "step-result", payload: { status: "success" } },
      {
        seq: 1,
        type: "step-start",
        payload: { stepId: "step-1", round: 0, sessionId: "session-1" },
      },
    ]);
    expect(run.runs().stepOf("session-1")?.seq).toBe(1);
    expect(run.runs().stepOf("session-0")?.seq).toBe(0);
    const ids = run.pendingEvents.map(({ id }) => id);
    expect(ids).toEqual(ids.toSorted());
  });

  it("hands over only from its current step, and never past its last one", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    expect(
      run.advance({ fromSeq: 0, nextSessionId: "session-2", at: ENDED }),
    ).toBeNull();
    expect(
      run.advance({ fromSeq: 1, nextSessionId: "session-2", at: ENDED }),
    ).toBeNull();
    expect(run.path().routeAfter(1)).toEqual({ kind: "end" });
    expect(run.steps).toHaveLength(2);
  });

  it("waits once the reply of a step that is not over ends", () => {
    const run = launched("goes-on", "waits");
    run.saved();

    expect(run.replyEnded({ seq: 0, marker: false, at: HANDED })).toBe(true);

    expect(run.status).toBe("waiting");
    expect(run.steps[0]?.status).toBe("waiting");
    expect(eventsOf(run)).toEqual([]);
  });

  it("succeeds when the reply of its last step that waits ends, and records the step's result and the run's finish", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    run.saved();

    expect(run.replyEnded({ seq: 1, marker: false, at: ENDED })).toBe(true);

    expect(run.status).toBe("success");
    expect(run.endedAt).toEqual(ENDED);
    expect(stepsOf(run)[1]).toMatchObject({
      status: "success",
      endedAt: ENDED,
    });
    expect(eventsOf(run)).toEqual([
      { seq: 1, type: "step-result", payload: { status: "success" } },
      { seq: null, type: "finish", payload: { status: "success" } },
    ]);
  });

  it("succeeds on a last step that goes on only once its reply ends with the marker", () => {
    const run = launched("goes-on");

    run.replyEnded({ seq: 0, marker: false, at: HANDED });
    expect(run.status).toBe("waiting");

    run.replyEnded({ seq: 0, marker: true, at: ENDED });
    expect(run.status).toBe("success");
  });

  it("never leaves success, and ignores the reply of a step it already left", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    expect(run.replyEnded({ seq: 0, marker: false, at: HANDED })).toBe(false);
    expect(run.status).toBe("running");

    run.replyEnded({ seq: 1, marker: false, at: ENDED });
    run.saved();
    expect(run.replyEnded({ seq: 1, marker: false, at: ENDED })).toBe(false);
    expect(run.status).toBe("success");
    expect(eventsOf(run)).toEqual([]);
  });

  it("takes back a hand-over whose session could not start: drops the step and its start, and the step before waits again", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    run.saved();

    expect(run.takeBack(1, ENDED)).toBe(true);

    expect(run.takenBack).toEqual([
      {
        seq: 1,
        events: [
          { type: "step-start", seq: 1 },
          { type: "step-result", seq: 0 },
        ],
      },
    ]);
    expect(run.status).toBe("waiting");
    expect(stepsOf(run)).toEqual([
      {
        seq: 0,
        stepId: "step-0",
        sessionId: "session-0",
        status: "waiting",
        endedAt: null,
      },
    ]);
    expect(
      run.advance({ fromSeq: 0, nextSessionId: "session-2", at: ENDED })
        ?.sessionId,
    ).toBe("session-2");
  });

  it("refuses to start a step its flow does not have", () => {
    expect(() =>
      FlowRunAggregate.start({
        id: "run-1",
        taskId: "task-1",
        sessionId: "session-0",
        ref: { level: "project", repoPath: "/code/platform", name: "ship" },
        source: null,
        snapshot: snapshotOf(),
        at: LAUNCHED,
      }),
    ).toThrow("a flow run starts no step its flow does not have");
  });

  it("drops a pending start it takes back before it was saved, and never takes back its first step", () => {
    const run = launched("goes-on", "waits");
    run.saved();
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    run.takeBack(1, ENDED);

    expect(eventsOf(run)).toEqual([]);
    expect(run.takeBack(0, ENDED)).toBe(false);
    expect(run.takeBack(5, ENDED)).toBe(false);
  });

  it("runs again when work starts on its current step after its reply ended, and records no event", () => {
    const run = launched("goes-on", "waits");
    run.replyEnded({ seq: 0, marker: false, at: HANDED });
    run.saved();

    expect(run.workStarted({ seq: 0, at: ENDED })).toBe(true);

    expect(run.status).toBe("running");
    expect(stepsOf(run)[0]).toMatchObject({ status: "running", endedAt: null });
    expect(eventsOf(run)).toEqual([]);
    expect(run.workStarted({ seq: 0, at: ENDED })).toBe(false);
  });

  it("ignores work started on a step it already left, and never leaves success", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    run.replyEnded({ seq: 1, marker: false, at: HANDED });

    expect(run.workStarted({ seq: 0, at: ENDED })).toBe(false);
    run.replyEnded({ seq: 1, marker: false, at: HANDED });
    expect(run.workStarted({ seq: 1, at: ENDED })).toBe(false);
    expect(run.status).toBe("success");
  });

  it("is interrupted with its current step only while it runs", () => {
    const run = launched("goes-on", "waits");
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    run.saved();

    expect(run.interrupt(ENDED)).toBe(true);

    expect(run.status).toBe("interrupted");
    expect(run.isOver()).toBe(false);
    expect(stepsOf(run).map((step) => step.status)).toEqual([
      "success",
      "interrupted",
    ]);
    expect(eventsOf(run)).toEqual([]);
    expect(run.interrupt(ENDED)).toBe(false);
    const waiting = launched("goes-on", "waits");
    waiting.replyEnded({ seq: 0, marker: false, at: HANDED });
    expect(waiting.interrupt(ENDED)).toBe(false);
    expect(waiting.status).toBe("waiting");
  });

  it("goes on from an interruption with the next work or reply of its current step", () => {
    const worked = launched("goes-on", "waits");
    worked.interrupt(HANDED);
    expect(worked.workStarted({ seq: 0, at: ENDED })).toBe(true);
    expect(worked.status).toBe("running");
    expect(worked.steps[0]?.status).toBe("running");

    const replied = launched("goes-on", "waits");
    replied.interrupt(HANDED);
    expect(replied.replyEnded({ seq: 0, marker: false, at: ENDED })).toBe(true);
    expect(replied.status).toBe("waiting");

    const handed = launched("goes-on", "waits");
    handed.interrupt(HANDED);
    expect(
      handed.advance({ fromSeq: 0, nextSessionId: "session-1", at: ENDED })
        ?.status,
    ).toBe("running");
    expect(handed.status).toBe("running");
  });

  it("hands over to a step without a session, which runs on its own", () => {
    const run = scripted();

    const step = run.advance({ fromSeq: 0, nextSessionId: null, at: HANDED });

    expect(step?.sessionId).toBeNull();
    expect(run.status).toBe("running");
    expect(eventsOf(run).at(-1)).toEqual({
      seq: 1,
      type: "step-start",
      payload: { stepId: "check", round: 0, sessionId: null },
    });
  });

  it("goes on to the next step when its script ends well", () => {
    const run = onScript("waits");

    const ended = run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: "session-2",
      outputs: {},
      at: ENDED,
    });

    expect(ended).toMatchObject({ kind: "next", step: { seq: 2 } });
    expect(stepsOf(run).map(({ status }) => status)).toEqual([
      "success",
      "success",
      "running",
    ]);
    expect(eventsOf(run)).toEqual([
      { seq: 1, type: "step-result", payload: { status: "success" } },
      {
        seq: 2,
        type: "step-start",
        payload: { stepId: "step-1", round: 0, sessionId: "session-2" },
      },
    ]);
  });

  it("ends the run well when its last step is a script that ends well", () => {
    const run = onScript();

    const ended = run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(ended).toEqual({ kind: "over", status: "success" });
    expect(run.status).toBe("success");
    expect(run.endedAt).toEqual(ENDED);
  });

  it("fails the run when its script fails, with the step's result and the run's finish", () => {
    const run = onScript("waits");

    const ended = run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: "session-2",
      outputs: {},
      at: ENDED,
    });

    expect(ended).toEqual({ kind: "over", status: "failed" });
    expect(run.status).toBe("failed");
    expect(run.endedAt).toEqual(ENDED);
    expect(stepsOf(run).at(-1)).toMatchObject({
      seq: 1,
      status: "failed",
      endedAt: ENDED,
    });
    expect(eventsOf(run)).toEqual([
      { seq: 1, type: "step-result", payload: { status: "failed" } },
      { seq: null, type: "finish", payload: { status: "failed" } },
    ]);
  });

  it("ignores the end of a script that is not the running step", () => {
    const run = onScript("waits");
    run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });

    expect(
      run.scriptEnded({
        seq: 1,
        status: "success",
        nextSessionId: null,
        outputs: {},
        at: ENDED,
      }),
    ).toEqual({ kind: "ignored" });
    expect(
      launched("goes-on", "waits").scriptEnded({
        seq: 0,
        status: "success",
        nextSessionId: null,
        outputs: {},
        at: ENDED,
      }),
    ).toEqual({ kind: "ignored" });
  });

  it("fails the run whose script step was left running by an app that stopped", () => {
    const run = onScript("waits");

    expect(run.interrupt(ENDED)).toBe(true);

    expect(run.status).toBe("failed");
    expect(eventsOf(run)).toEqual([
      { seq: 1, type: "step-result", payload: { status: "failed" } },
      { seq: null, type: "finish", payload: { status: "failed" } },
    ]);
  });

  it("keeps the outputs of a script step and hands them, by step id, to the steps after it", () => {
    const run = onScript("waits");

    run.scriptEnded({
      seq: 1,
      status: "success",
      nextSessionId: "session-2",
      outputs: { pr_url: "https://example.test/pr/1" },
      at: ENDED,
    });

    expect(run.stepAt(1)?.outputs).toEqual({
      pr_url: "https://example.test/pr/1",
    });
    expect(run.runs().outputsBefore(2)).toEqual({
      "step-0": { outputs: {} },
      check: { outputs: { pr_url: "https://example.test/pr/1" } },
    });
    expect(run.runs().outputsBefore(1)).toEqual({ "step-0": { outputs: {} } });
  });

  it("keeps the outputs of a script step that failed", () => {
    const run = onScript("waits");

    run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: { outcome: "red" },
      at: ENDED,
    });

    expect(run.stepAt(1)?.outputs).toEqual({ outcome: "red" });
  });
});
