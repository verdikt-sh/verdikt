import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotScriptStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { SnapshotMergeStep } from "@repo/core/modules/flow/domain/flow/merge.types";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T10:05:00.000Z");

function script(id: string): SnapshotScriptStep {
  return {
    kind: "script",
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
    notify: null,
  };
}

const PARTS: SnapshotStep = {
  ...script("parts"),
  foreach: "api\nweb\ndocs",
  variantStep: {
    keep: "artifacts",
    state: [],
    budget: null,
    workspace: "own",
  },
};

const PICK: SnapshotChooseStep = {
  kind: "choose",
  id: "pick",
  variants: "parts",
  question: null,
  judge: null,
  decides: false,
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

const SHIP = script("ship");

const JOIN: SnapshotMergeStep = {
  kind: "merge",
  id: "join",
  joins: "parts",
  resolve: { model: "sonnet", effort: "medium", always: false },
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function skill(id: string): SnapshotSkillStep {
  return {
    kind: "skill",
    id,
    skill: id,
    args: null,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    mcp: [],
    agent: null,
  };
}

const PLAN = skill("plan");

const DRAFTS: SnapshotSkillStep = {
  ...skill("drafts"),
  foreach: "api\nweb",
  variantStep: {
    keep: "artifacts",
    state: [],
    budget: null,
    workspace: "own",
  },
};

const PICK_DRAFTS: SnapshotChooseStep = { ...PICK, variants: "drafts" };

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  return launchedIn(null, steps);
}

function launchedIn(
  sessionId: string | null,
  steps: SnapshotStep[],
): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "try-ab",
    argument: "",
    argumentSecret: false,
    inputs: [],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "try-ab" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function ended(
  run: FlowRunAggregate,
  { seq, status = "success" }: { seq: number; status?: "success" | "failed" },
) {
  return run.scriptEnded({
    seq,
    status,
    outputs: {},
    nextSessionId: null,
    at: LATER,
  });
}

function setAside(run: FlowRunAggregate, seq: number) {
  return run.variantSetAside({
    seq,
    outcome: { kind: "set-aside" },
    nextSessionId: null,
    at: LATER,
  });
}

function ready(
  run: FlowRunAggregate,
  failed: { index: number; reason: string }[] = [],
) {
  return run.variantsReady({
    seq: 0,
    outcome: { kind: "lanes", commit: "c0", failed },
    nextSessionId: null,
    at: LATER,
  });
}

function draftsStarted(): FlowRunAggregate {
  const run = launchedIn("s-plan", [PLAN, DRAFTS, PICK_DRAFTS, SHIP]);
  run.advance({ fromSeq: 0, nextSessionId: null, at: LATER });
  run.variantsReady({
    seq: 1,
    outcome: { kind: "lanes", commit: "c0", failed: [] },
    nextSessionId: null,
    laneSessionIds: ["s-api", "s-web"],
    at: LATER,
  });
  return run;
}

function statuses(run: FlowRunAggregate) {
  return run.steps.map(({ seq, status }) => [seq, status]);
}

describe("FlowRunAggregate, the own lanes of a foreach: step", () => {
  it("keeps each lane of the step it plays under way, one that ended included, and only the step before it past", () => {
    const run = draftsStarted();
    ended(run, { seq: 2 });

    expect(run.isPast("s-plan")).toBe(true);
    expect(run.isPast("s-api")).toBe(false);
    expect(run.isPast("s-web")).toBe(false);
  });

  it("starts every lane at once from the start snapshot, each a live step run", () => {
    const run = launched(PARTS, PICK, SHIP);

    const gone = ready(run);

    expect(gone).toMatchObject({ kind: "lanes" });
    expect(
      gone.kind === "lanes" ? gone.steps.map(({ seq }) => seq) : [],
    ).toEqual([1, 2, 3]);
    expect(run.stepAt(0)?.startCommit).toBe("c0");
    expect(run.liveSeqs()).toEqual([1, 2, 3]);
    expect(run.currentPlay()?.seq).toBe(0);
    expect(run.variantPhase()).toStrictEqual({ kind: "playing", seq: 0 });
    expect(run.status).toBe("running");
  });

  it("ends a lane without starting another, accepts a command on any live lane and ignores one on a lane that ended or a seq that is not live", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);

    expect(ended(run, { seq: 2 }).kind).toBe("held");
    expect(run.liveSeqs()).toEqual([1, 3]);
    expect(run.steps.map(({ seq }) => seq)).toEqual([0, 1, 2, 3]);
    expect(ended(run, { seq: 2 }).kind).toBe("ignored");
    expect(ended(run, { seq: 7 }).kind).toBe("ignored");
    expect(run.workStarted({ seq: 2, at: LATER })).toBe(false);
    expect(run.variantPhase()).toStrictEqual({ kind: "playing", seq: 0 });
  });

  it("sets every lane aside at once when the last one ends, then goes on to the choose step", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 3 });
    ended(run, { seq: 1 });
    ended(run, { seq: 2 });

    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 0 });
    expect(run.variantRequest()).toMatchObject({
      kind: "setting-aside-lanes",
      seq: 0,
      start: "c0",
      lanes: [
        { seq: 1, place: expect.objectContaining({ label: "api" }) },
        { seq: 2, place: expect.objectContaining({ label: "web" }) },
        { seq: 3, place: expect.objectContaining({ label: "docs" }) },
      ],
    });

    setAside(run, 0);

    expect(run.stepAt(0)?.status).toBe("success");
    expect(run.currentStep()?.stepId).toBe("pick");
    expect(run.variantPhase()).toBeNull();
  });

  it("goes on to the choose step without the lane that failed", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    ended(run, { seq: 2 });
    ended(run, { seq: 3 });

    setAside(run, 0);

    expect(run.stepAt(0)?.status).toBe("success");
    expect(run.currentStep()?.stepId).toBe("pick");
    expect(
      run.choiceAt(4)?.variants.map(({ label, ruledOut: why }) => [label, why]),
    ).toEqual([
      ["api", "failed"],
      ["web", null],
      ["docs", null],
    ]);
  });

  it("fails the step, held, when every lane of a choose step failed, and reruns them all on Retry", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    for (const seq of [1, 2, 3]) {
      ended(run, { seq, status: "failed" });
    }
    setAside(run, 0);

    expect(run.stepAt(0)?.status).toBe("failed");
    expect(run.status).toBe("waiting");

    run.rerun({ seq: 0, sessionId: null, at: LATER });

    expect(run.runningLanes().map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  it("lets the other lanes of a merge finish when one fails, then fails the step, held, and reruns only the failed lane on Retry", () => {
    const run = launched(PARTS, JOIN, SHIP);
    ready(run);

    ended(run, { seq: 1, status: "failed" });

    expect(run.status).toBe("running");
    expect(run.liveSeqs()).toEqual([2, 3]);

    ended(run, { seq: 2 });
    ended(run, { seq: 3 });
    setAside(run, 0);

    expect(statuses(run)).toEqual([
      [0, "failed"],
      [1, "failed"],
      [2, "success"],
      [3, "success"],
    ]);
    expect(run.status).toBe("waiting");

    const again = run.rerun({ seq: 0, sessionId: null, at: LATER });

    expect(again?.seq).toBe(1);
    expect(run.runningLanes().map(({ seq }) => seq)).toEqual([1]);
    expect(run.liveSeqs()).toEqual([1]);
    expect(run.stepAt(0)?.status).toBe("running");

    ended(run, { seq: 1 });

    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 0 });
  });

  it("gives the stop to each lane that failed and to the last one, once every lane ended, never to a lane that worked", () => {
    const run = launched(PARTS, JOIN, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });

    expect(run.stopAt(1)).toBeNull();

    ended(run, { seq: 2 });
    ended(run, { seq: 3 });
    setAside(run, 0);

    expect(run.stopAt(1)).toEqual({ kind: "failed" });
    expect(run.stopAt(2)).toBeNull();
    expect(run.stopAt(3)).toEqual({ kind: "failed" });
  });

  it("gives a limit to the last lane alone, the only one that can take one more round", () => {
    const run = launched(
      {
        ...PARTS,
        route: {
          answer: null,
          max: 0,
          next: { kind: "jump", to: { kind: "step", id: "parts" } },
        },
      },
      PICK,
    );
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    ended(run, { seq: 2 });
    ended(run, { seq: 3 });
    setAside(run, 0);

    expect(run.stopAt(1)).toBeNull();
    expect(run.stopAt(3)).toMatchObject({ kind: "limit" });
  });

  it("fails the lane whose worktree could not be made, and starts the others", () => {
    const run = launched(PARTS, PICK, SHIP);

    const gone = ready(run, [{ index: 1, reason: "git worktree add failed" }]);

    expect(
      gone.kind === "lanes" ? gone.steps.map(({ seq }) => seq) : [],
    ).toEqual([1, 3]);
    expect(run.stepAt(2)?.status).toBe("failed");
    expect(run.stepAt(2)?.failure).toBe("git worktree add failed");
    expect(run.liveSeqs()).toEqual([1, 3]);
  });

  it("interrupts only the lanes that still run, and leaves a last lane that ended as it ended", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 3 });

    run.interrupt(LATER);

    expect(statuses(run).slice(1)).toEqual([
      [1, "interrupted"],
      [2, "interrupted"],
      [3, "success"],
    ]);
    expect(run.stepAt(3)?.endedAt).toEqual(LATER);
  });

  it("tells which lanes a Retry reruns, the failed one beside those that were cut, and none on a lane that worked", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    ended(run, { seq: 2 });
    expect(run.rerunVariantsAt(3)).toEqual([]);

    run.interrupt(LATER);

    const seqs = (seq: number) =>
      run.rerunVariantsAt(seq).map((lane) => lane.seq);
    expect(seqs(3)).toEqual([1, 3]);
    expect(seqs(1)).toEqual([1, 3]);
    expect(seqs(2)).toEqual([]);
  });

  it("cancels the lanes still running on Skip of the step, and goes on below the step, held at the choose step that needed them", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    run.interrupt(LATER);

    expect(statuses(run).slice(1)).toEqual([
      [1, "failed"],
      [2, "interrupted"],
      [3, "interrupted"],
    ]);

    const gone = run.skip({ seq: 0, nextSessionId: null, at: LATER });

    expect(gone?.kind).toBe("held");
    expect(statuses(run).slice(0, 4)).toEqual([
      [0, "canceled"],
      [1, "failed"],
      [2, "canceled"],
      [3, "canceled"],
    ]);
    expect(run.currentStep()?.stepId).toBe("pick");
    expect(run.liveSeqs()).toEqual([4]);
  });

  it("skips the one lane asked, and goes on with the others", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });
    run.interrupt(LATER);

    expect(run.skip({ seq: 3, nextSessionId: null, at: LATER })?.kind).toBe(
      "held",
    );
    expect(run.status).toBe("interrupted");
    expect(run.stepAt(2)?.status).toBe("interrupted");
    expect(run.stepAt(3)?.skippedAt).toEqual(LATER);
    expect(run.stepToOpen()?.seq).toBe(2);

    run.skip({ seq: 2, nextSessionId: null, at: LATER });

    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 0 });
    setAside(run, 0);
    expect(run.currentStep()?.stepId).toBe("pick");
    expect(run.choiceAt(4)?.variants.map(({ ruledOut: why }) => why)).toEqual([
      null,
      "skipped",
      "skipped",
    ]);
  });

  it("skips nothing from a lane that ended, and leaves the others to go on", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });
    run.interrupt(LATER);

    expect(run.skipTargetsAt(1)).toBeNull();
    expect(run.skip({ seq: 1, nextSessionId: null, at: LATER })).toBeNull();

    expect(run.stepAt(0)?.endedAt).toBeNull();
    expect(run.stepAt(2)?.status).toBe("interrupted");
  });

  it.each(["running", "paused"] as const)(
    "refuses Retry on a %s run while its lanes are set aside after a Skip",
    (state) => {
      const run = launched(PARTS, PICK, SHIP);
      ready(run);
      ended(run, { seq: 1, status: "failed" });
      ended(run, { seq: 2 });
      ended(run, { seq: 3 });
      run.variantSetAside({
        seq: 0,
        outcome: { kind: "failed", reason: "git refused" },
        nextSessionId: null,
        at: LATER,
      });
      if (state === "paused") {
        run.pause(LATER);
      }

      run.skip({ seq: 1, nextSessionId: null, at: LATER });

      expect(run.status).toBe("running");
      expect(run.variantRequest()).toMatchObject({
        kind: "setting-aside-lanes",
        seq: 0,
      });
      expect(run.rerunVariantsAt(1)).toEqual([]);
      expect(run.rerun({ seq: 1, sessionId: null, at: LATER })).toBeNull();
      expect(run.stepAt(1)?.status).toBe("failed");

      setAside(run, 0);

      expect(run.stepAt(0)?.status).toBe("success");
      expect(run.currentPlay()?.stepId).toBe(
        state === "paused" ? "parts" : "pick",
      );
    },
  );

  it("fails a step whose referenced list gives more than 6 lanes before any worktree is made", () => {
    const run = launched(
      { ...PARTS, foreach: "a\nb\nc\nd\ne\nf\ng" },
      PICK,
      SHIP,
    );

    expect(run.stepAt(0)?.status).toBe("failed");
    expect(run.stepAt(0)?.failure).toBe(
      "Step 1 keeps 7 lane worktrees at once, and a flow keeps at most 6: list fewer items or use workspace: shared.",
    );
    expect(run.variantPhase()).toBeNull();
    expect(run.status).toBe("waiting");
  });

  it("fails only the lane whose session ended, and lets the others go on", () => {
    const run = draftsStarted();

    expect(
      run.sessionEnded({ seq: 2, reason: "Its session ended.", at: LATER }),
    ).toBe(true);

    expect(run.stepAt(2)).toMatchObject({
      status: "failed",
      failure: "Its session ended.",
    });
    expect(run.liveSeqs()).toEqual([3]);
    expect(run.status).toBe("running");
  });

  it("cancels every lane still live when the run stops, and keeps the result of a lane that ended", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });

    run.cancel(LATER);

    expect(statuses(run)).toEqual([
      [0, "canceled"],
      [1, "success"],
      [2, "canceled"],
      [3, "canceled"],
    ]);
    expect(run.steps.every(({ endedAt }) => endedAt !== null)).toBe(true);
  });

  it("closes its lanes when the run ends before a step joins them, and not before", () => {
    const run = launched(PARTS, PICK, SHIP);
    ready(run);

    expect(run.closingLanes()).toEqual([]);

    run.cancel(LATER);

    expect(run.closingLanes()).toEqual([1, 2, 3]);
    expect(launched(SHIP).closingLanes()).toEqual([]);
  });

  describe("of a skill step", () => {
    it("opens a session of its own for every lane", () => {
      const run = draftsStarted();

      expect(run.steps.map(({ seq, sessionId }) => [seq, sessionId])).toEqual([
        [0, "s-plan"],
        [1, null],
        [2, "s-api"],
        [3, "s-web"],
      ]);
      expect(run.liveSeqs()).toEqual([2, 3]);
    });

    it("ends a lane on its Next step without starting another, and sets the lanes aside once the last one goes on", () => {
      const run = draftsStarted();

      expect(
        run.advance({ fromSeq: 3, nextSessionId: "s-next", at: LATER }),
      ).toBeNull();
      expect(run.stepAt(3)?.status).toBe("success");
      expect(run.liveSeqs()).toEqual([2]);
      expect(run.status).toBe("running");
      expect(run.steps).toHaveLength(4);

      run.advance({ fromSeq: 2, nextSessionId: "s-next", at: LATER });

      expect(run.variantPhase()).toStrictEqual({
        kind: "setting-aside",
        seq: 1,
      });
    });

    it("waits on a lane whose reply ended while another lane still works, and on the run once none works", () => {
      const run = draftsStarted();

      expect(run.replyEnded({ seq: 2, marker: false, at: LATER })).toBe(true);
      expect(run.stepAt(2)?.status).toBe("waiting");
      expect(run.status).toBe("running");

      run.replyEnded({ seq: 3, marker: false, at: LATER });

      expect(run.status).toBe("waiting");
      expect(run.liveSeqs()).toEqual([2, 3]);
    });

    it("leaves a lane that waits for the user as it is when the lanes that ran are interrupted", () => {
      const run = draftsStarted();
      run.replyEnded({ seq: 2, marker: false, at: LATER });

      expect(run.interrupt(LATER)).toBe(true);

      expect(run.stepAt(2)?.status).toBe("waiting");
      expect(run.stepAt(3)?.status).toBe("interrupted");
      expect(run.status).toBe("interrupted");
      run.advance({ fromSeq: 2, nextSessionId: null, at: LATER });
      expect(run.stepAt(2)?.status).toBe("success");
      run.rerun({ seq: 3, sessionId: "s-web-2", at: LATER });
      expect(run.stepAt(3)?.status).toBe("running");
      expect(run.status).toBe("running");
    });

    it("starts the step after the join from the last session of the task's worktree, never from a lane's", () => {
      const run = draftsStarted();
      run.advance({ fromSeq: 2, nextSessionId: null, at: LATER });
      run.advance({ fromSeq: 3, nextSessionId: null, at: LATER });
      setAside(run, 1);

      expect(run.runs().sessionIds().at(-1)).toBe("s-web");
      expect(run.sessionFrom()).toBe("s-plan");
    });

    it("opens a new session for every lane it plays again on Retry", () => {
      const run = draftsStarted();
      run.interrupt(LATER);

      run.rerun({
        seq: 1,
        sessionId: "s-ignored",
        laneSessionIds: ["s-api-2", "s-web-2"],
        at: LATER,
      });

      expect(run.stepAt(2)?.sessionId).toBe("s-api-2");
      expect(run.stepAt(3)?.sessionId).toBe("s-web-2");
    });
  });
});
