import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ENDED = new Date("2026-12-01T10:09:00.000Z");

const IMPLEMENT: SnapshotStep = {
  kind: "skill",
  mcp: [],
  tools: [],
  agent: null,
  notify: null,
  confirm: false,
  foreach: null,
  variantStep: null,
  id: "impl",
  skill: "implement",
  args: null,
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  outputs: [
    {
      key: "pr_url",
      type: "url",
      required: true,
      secret: false,
      refresh: null,
      show: true,
    },
    {
      key: "notes",
      type: "text",
      required: false,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
  route: null,
};

const REVIEW: SnapshotStep = {
  kind: "skill",
  mcp: [],
  tools: [],
  agent: null,
  notify: null,
  confirm: false,
  foreach: null,
  variantStep: null,
  id: "review",
  skill: "review",
  args: null,
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  outputs: null,
  route: null,
};

const CHECK: SnapshotStep = {
  kind: "script",
  notify: null,
  confirm: false,
  foreach: null,
  variantStep: null,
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
  outputs: [
    {
      key: "outcome",
      type: "text",
      required: true,
      secret: false,
      refresh: null,
      show: true,
    },
  ],
  route: null,
  secrets: [],
};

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
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

describe("FlowRunAggregate, its step outputs", () => {
  it("names the required outputs its step has not recorded yet", () => {
    const run = launched(IMPLEMENT, REVIEW);

    expect(run.path().missingOf(0)).toEqual(["pr_url"]);
    expect(run.path().missingOf(1)).toEqual([]);
    expect(run.path().missingOf(9)).toEqual([]);
  });

  it("does not hand over from a step missing a required output: the step waits instead", () => {
    const run = launched(IMPLEMENT, REVIEW);

    expect(
      run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED }),
    ).toBeNull();

    expect(run.status).toBe("waiting");
    expect(run.stepAt(0)?.status).toBe("waiting");
    expect(run.steps).toHaveLength(1);
  });

  it("records an output of its current step, and hands over once none is missing", () => {
    const run = launched(IMPLEMENT, REVIEW);

    expect(
      run.recordOutput({
        seq: 0,
        output: { key: "pr_url", value: "https://example.test/pr/1" },
        at: HANDED,
      }),
    ).toBe(true);

    expect(run.stepAt(0)?.outputs).toEqual({
      pr_url: "https://example.test/pr/1",
    });
    expect(run.path().missingOf(0)).toEqual([]);
    expect(
      run.advance({ fromSeq: 0, nextSessionId: "session-1", at: ENDED }),
    ).not.toBeNull();
  });

  it("records no output of a step it already left or of a run that is over", () => {
    const run = launched(REVIEW, REVIEW);
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    expect(
      run.recordOutput({
        seq: 0,
        output: { key: "pr_url", value: "x" },
        at: ENDED,
      }),
    ).toBe(false);
    expect(run.stepAt(0)?.outputs).toEqual({});
  });

  it("does not finish on a last step missing a required output: it waits", () => {
    const run = launched(IMPLEMENT);

    expect(run.replyEnded({ seq: 0, marker: true, at: ENDED })).toBe(true);

    expect(run.status).toBe("waiting");
    expect(run.endedAt).toBeNull();
    expect(run.heldFor(0)).toEqual(["pr_url"]);
  });

  it("holds a script step that ended well without a required output, and goes on once its value is entered", () => {
    const run = launched(CHECK, REVIEW);

    expect(
      run.scriptEnded({
        seq: 0,
        status: "success",
        nextSessionId: "session-1",
        outputs: {},
        at: HANDED,
      }),
    ).toEqual({ kind: "held" });
    expect(run.status).toBe("waiting");
    expect(run.stepAt(0)?.status).toBe("waiting");

    const end = run.entered({
      seq: 0,
      output: { key: "outcome", value: "green" },
      nextSessionId: "session-1",
      at: ENDED,
    });

    expect(end.kind).toBe("next");
    expect(run.stepAt(0)?.outputs).toEqual({ outcome: "green" });
    expect(run.stepAt(1)?.sessionId).toBe("session-1");
  });

  it("tells the outputs a held step lacks, once", () => {
    const run = launched(IMPLEMENT);
    run.replyEnded({ seq: 0, marker: true, at: HANDED });

    expect(run.endsToTell()).toMatchObject([
      { props: { seq: 0, missing: ["pr_url"] } },
    ]);

    run.saved();

    expect(run.endsToTell()).toEqual([]);
  });

  it("finishes the run once the last value of a held last step is entered", () => {
    const run = launched(IMPLEMENT);
    run.replyEnded({ seq: 0, marker: true, at: HANDED });

    expect(
      run.entered({
        seq: 0,
        output: { key: "pr_url", value: "https://example.test/pr/1" },
        nextSessionId: null,
        at: ENDED,
      }),
    ).toEqual({ kind: "over", status: "success" });
    expect(run.status).toBe("success");
  });

  it("goes on from a held skill step once its last missing value is entered", () => {
    const run = launched(IMPLEMENT, REVIEW);
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    const end = run.entered({
      seq: 0,
      output: { key: "pr_url", value: "https://example.test/pr/1" },
      nextSessionId: "session-1",
      at: ENDED,
    });

    expect(end.kind).toBe("next");
    expect(run.stepAt(0)?.status).toBe("success");
    expect(run.stepAt(1)?.sessionId).toBe("session-1");
  });

  it("holds no step that only waits for the user: nothing is missing yet, and no value is entered", () => {
    const run = launched(IMPLEMENT, REVIEW);
    run.replyEnded({ seq: 0, marker: false, at: HANDED });

    expect(run.heldFor(0)).toEqual([]);
    expect(
      run.entered({
        seq: 0,
        output: { key: "pr_url", value: "https://example.test/pr/1" },
        nextSessionId: "session-1",
        at: ENDED,
      }),
    ).toEqual({ kind: "ignored" });
  });

  it("refuses an entered value its step does not declare or does not miss", () => {
    const run = launched(IMPLEMENT, REVIEW);
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });

    expect(
      run.entered({
        seq: 0,
        output: { key: "branch", value: "main" },
        nextSessionId: null,
        at: ENDED,
      }),
    ).toEqual({ kind: "ignored" });
    expect(run.stepAt(0)?.outputs).toEqual({});
  });

  it("reruns a step missing an output in the same step run, its round unchanged, in a new session", () => {
    const run = launched(IMPLEMENT, REVIEW);
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    run.saved();

    const step = run.rerun({ seq: 0, sessionId: "session-0b", at: ENDED });

    expect(step).toBe(run.stepAt(0));
    expect(step).toMatchObject({
      seq: 0,
      round: 0,
      sessionId: "session-0b",
      status: "running",
    });
    expect(run.status).toBe("running");
    expect(run.steps).toHaveLength(1);
  });

  it("reruns nothing but its current step held for a missing output", () => {
    const run = launched(REVIEW, IMPLEMENT);

    expect(run.rerun({ seq: 0, sessionId: "s", at: HANDED })).toBeNull();
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
    expect(run.rerun({ seq: 0, sessionId: "s", at: ENDED })).toBeNull();
    expect(run.rerun({ seq: 1, sessionId: "s", at: ENDED })).toBeNull();
  });
});
