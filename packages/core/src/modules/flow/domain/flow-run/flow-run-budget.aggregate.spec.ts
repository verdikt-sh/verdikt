import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotScriptStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T10:05:00.000Z");
const REACHED = new Date("2026-12-01T10:30:00.000Z");

const TRY: SnapshotScriptStep = {
  kind: "script",
  confirm: false,
  foreach: "careful\nterse",
  variantStep: {
    keep: "artifacts",
    state: [],
    budget: { minutes: 30, tokens: null },
    workspace: "shared",
  },
  id: "try",
  script: {
    level: "project",
    root: "/code/platform",
    path: "scripts/try.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  outputs: [
    {
      key: "plan",
      type: "text",
      required: true,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
  route: null,
  secrets: [],
  notify: null,
};

const PICK: SnapshotChooseStep = {
  kind: "choose",
  id: "pick",
  variants: "try",
  question: null,
  judge: null,
  decides: false,
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function playing(): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "try-ab",
    argument: "",
    argumentSecret: false,
    inputs: [],
    steps: [TRY, PICK],
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: null,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "try-ab" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.variantsReady({
    seq: 0,
    outcome: { kind: "start", commit: "c0" },
    nextSessionId: null,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function eventsOf(run: FlowRunAggregate) {
  return run.pendingEvents.map(({ seq, content: { type, payload } }) => ({
    seq,
    type,
    payload,
  }));
}

describe("FlowRunAggregate, a variant at its budget", () => {
  it("keeps a script variant running until its script has ended, then ends it as a success without its outputs, and plays the next one once set aside", () => {
    const run = playing();

    const reached = run.budgetReached({
      seq: 1,
      nextSessionId: null,
      at: REACHED,
    });

    expect(reached.kind).toBe("held");
    expect(run.stepAt(1)?.status).toBe("running");
    expect(run.variantPhase()).toStrictEqual({ kind: "playing", seq: 0 });
    expect(
      run.budgetReached({ seq: 1, nextSessionId: null, at: LATER }).kind,
    ).toBe("ignored");

    const gone = run.scriptEnded({
      seq: 1,
      status: "failed",
      outputs: {},
      nextSessionId: null,
      at: REACHED,
    });

    expect(gone.kind).toBe("held");
    expect(run.stepAt(1)?.status).toBe("success");
    expect(run.stepAt(1)?.budgetReachedAt).toEqual(REACHED);
    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 1 });
    expect(eventsOf(run)).toEqual([
      { seq: 1, type: "budget-reached", payload: { status: "success" } },
      { seq: 1, type: "step-result", payload: { status: "success" } },
    ]);

    run.variantSetAside({
      seq: 1,
      outcome: { kind: "set-aside" },
      nextSessionId: null,
      at: REACHED,
    });

    expect(run.currentStep()?.item?.value).toBe("terse");
    expect(run.currentStep()?.budgetReachedAt).toBeNull();
  });

  it("fails a variant past its budget whose script could not run", () => {
    const run = playing();
    run.budgetReached({ seq: 1, nextSessionId: null, at: REACHED });

    run.scriptEnded({
      seq: 1,
      status: "error",
      failure: "The script of this step could not run.",
      outputs: {},
      nextSessionId: null,
      at: REACHED,
    });

    expect(run.stepAt(1)).toMatchObject({
      status: "failed",
      failure: "The script of this step could not run.",
    });
  });

  it("forgets the budget reached by a variant the app stopped before its script ended, once that variant runs again", () => {
    const run = playing();
    run.budgetReached({ seq: 1, nextSessionId: null, at: REACHED });
    run.interrupt(REACHED);

    run.rerun({ seq: 1, sessionId: null, laneSessionIds: [], at: REACHED });

    expect(run.stepAt(1)).toMatchObject({
      status: "running",
      budgetReachedAt: null,
    });
  });

  it("ignores a budget reached by a variant that already ended", () => {
    const run = playing();
    run.scriptEnded({
      seq: 1,
      status: "success",
      outputs: { plan: "p" },
      nextSessionId: null,
      at: LATER,
    });
    run.saved();

    const gone = run.budgetReached({
      seq: 1,
      nextSessionId: null,
      at: REACHED,
    });

    expect(gone.kind).toBe("ignored");
    expect(run.stepAt(1)?.budgetReachedAt).toBeNull();
    expect(eventsOf(run)).toEqual([]);
  });
});
