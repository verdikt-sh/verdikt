import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotScriptStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { forkSkill } from "@repo/core/test-utils/fork-run-testing";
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

const TRY: SnapshotScriptStep = {
  ...script("try"),
  foreach: "careful\nterse",
  variantStep: {
    keep: "artifacts",
    state: [],
    budget: null,
    workspace: "shared",
  },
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

const SHIP = script("ship");

const TALK: SnapshotSkillStep = {
  kind: "skill",
  id: "try",
  skill: "try",
  args: null,
  transition: "waits",
  model: "opus",
  effort: "high",
  session: "new",
  foreach: "careful\nterse",
  variantStep: TRY.variantStep,
  outputs: null,
  route: null,
  confirm: false,
  notify: null,
  mcp: [],
  tools: [],
  agent: null,
};
const VARIANTS = { foreach: TRY.foreach, variantStep: TRY.variantStep };

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "try-ab",
    argument: "",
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
    sessionId: null,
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

function ready(run: FlowRunAggregate) {
  return run.variantsReady({
    seq: 0,
    outcome: { kind: "start", commit: "c0" },
    nextSessionId: null,
    at: LATER,
  });
}

function skipped(run: FlowRunAggregate, seq: number) {
  return run.skip({ seq, nextSessionId: null, at: LATER });
}

function answered(run: FlowRunAggregate, answer: string) {
  return run.answered({
    seq: 3,
    answer,
    fields: {},
    answerer: PERSON,
    nextSessionId: null,
    at: LATER,
  });
}

function allFailed(): FlowRunAggregate {
  const run = launched(TRY, PICK, SHIP);
  ready(run);
  for (const seq of [1, 2]) {
    ended(run, { seq, status: "failed" });
    setAside(run, seq);
  }
  return run;
}

function played(): FlowRunAggregate {
  const run = launched(TRY, PICK, SHIP);
  ready(run);
  ended(run, { seq: 1 });
  setAside(run, 1);
  ended(run, { seq: 2 });
  setAside(run, 2);
  return run;
}

describe("FlowRunAggregate, a variant step", () => {
  it("waits for the start snapshot before its first variant plays", () => {
    const run = launched(TRY, PICK, SHIP);

    expect(run.key).toBe("r1");
    expect(run.variantPhase()).toStrictEqual({ kind: "starting", seq: 0 });
    expect(run.steps.map(({ seq }) => seq)).toStrictEqual([0]);

    const gone = ready(run);

    expect(gone.kind).toBe("next");
    expect(run.currentStep()?.item?.value).toBe("careful");
    expect(run.variantPhase()).toStrictEqual({ kind: "playing", seq: 0 });
  });

  it("sets each ended variant aside before the next one plays from the same start", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);

    ended(run, { seq: 1 });

    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 1 });
    expect(run.currentStep()?.seq).toBe(1);
    expect(run.currentStep()?.status).toBe("success");

    setAside(run, 1);

    expect(run.currentStep()?.item?.value).toBe("terse");
    expect(run.variantPhase()).toStrictEqual({ kind: "playing", seq: 0 });
  });

  it("collects the variants once the last one is set aside, and goes on to the choose step", () => {
    const run = played();

    expect(run.currentStep()?.stepId).toBe("pick");
    expect(run.status).toBe("suspended");
    expect(run.variantPhase()).toBeNull();
  });

  it("sets a failed variant aside and plays the next one", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);

    ended(run, { seq: 1, status: "failed" });

    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 1 });

    expect(setAside(run, 1).kind).toBe("next");
    expect(run.stepAt(1)?.status).toBe("failed");
    expect(run.stepAt(0)?.status).toBe("running");
    expect(run.currentStep()?.item?.value).toBe("terse");
    expect(run.status).toBe("running");
  });

  it("offers the variants that succeeded, and refuses the one set aside", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });
    setAside(run, 1);
    ended(run, { seq: 2, status: "failed" });
    setAside(run, 2);

    expect(run.stepAt(0)?.status).toBe("success");
    expect(run.status).toBe("suspended");
    expect(
      run.choiceAt(3)?.variants.map(({ label, ruledOut: why }) => [label, why]),
    ).toStrictEqual([
      ["careful", null],
      ["terse", "failed"],
    ]);
    expect(answered(run, "terse").kind).toBe("ignored");
    expect(answered(run, "careful").kind).toBe("held");
  });

  it("fails the step, held, once every variant failed, and tells it only then", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    run.saved();
    setAside(run, 1);

    expect(run.endsToTell()).toStrictEqual([]);
    run.saved();

    ended(run, { seq: 2, status: "failed" });
    run.saved();
    setAside(run, 2);

    expect(run.stepAt(0)?.status).toBe("failed");
    expect(run.status).toBe("waiting");
    expect(run.variantPhase()).toBeNull();
    expect(
      run
        .endsToTell()
        .map(({ props }) => ("step" in props ? props.step : null)),
    ).toStrictEqual(["try"]);
  });

  it("plays every variant again on Retry of a step whose variants all failed", () => {
    const run = allFailed();

    const again = run.rerun({ seq: 2, sessionId: null, at: LATER });

    expect(again).toMatchObject({ seq: 3, stepId: "try", round: 1 });
    expect(run.status).toBe("running");
    expect(run.variantPhase()).toStrictEqual({ kind: "starting", seq: 3 });
    expect(run.stepAt(1)?.status).toBe("failed");
  });

  it("skips one variant alone when the app stopped while it played", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    run.interrupt(LATER);

    expect(skipped(run, 1)).toStrictEqual({ kind: "held" });

    expect(run.stepAt(1)?.skippedAt).toStrictEqual(LATER);
    expect(run.stepAt(0)?.endedAt).toBeNull();
    expect(run.variantPhase()).toStrictEqual({ kind: "setting-aside", seq: 1 });

    setAside(run, 1);
    expect(run.currentStep()?.item?.value).toBe("terse");
    ended(run, { seq: 2 });
    setAside(run, 2);

    expect(run.currentStep()?.stepId).toBe("pick");
    expect(
      run.choiceAt(3)?.variants.map(({ label, ruledOut: why }) => [label, why]),
    ).toStrictEqual([
      ["careful", "skipped"],
      ["terse", null],
    ]);
  });

  it.each(["success", "failed"] as const)(
    "offers no Skip on a variant that ended in %s while the next one was cut",
    (status) => {
      const run = launched(TRY, PICK, SHIP);
      ready(run);
      ended(run, { seq: 1, status });
      setAside(run, 1);
      run.interrupt(LATER);

      expect(run.skipTargetsAt(1)).toBeNull();
      expect(run.skipTargetsAt(2)).toStrictEqual([]);
      expect(run.rerunVariantsAt(1)).toStrictEqual([]);
    },
  );

  it("starts nothing after a variant skipped during a pause, until Resume", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    run.pause(LATER);
    run.interrupt(LATER);

    skipped(run, 1);

    expect(run.stepAt(1)?.skippedAt).toStrictEqual(LATER);
    expect(run.status).toBe("waiting");
    expect(run.isPaused()).toBe(true);
    expect(run.variantRequest()).toBeNull();

    expect(run.resume({ nextSessionId: null, at: LATER })).toStrictEqual({
      kind: "held",
    });

    expect(run.status).toBe("running");
    expect(run.variantRequest()).toMatchObject({
      kind: "setting-aside",
      seq: 1,
    });
    setAside(run, 1);
    expect(run.currentStep()?.item?.value).toBe("terse");
  });

  it.each(["success", "failed"] as const)(
    "starts nothing after a step stopped on a %s variant it could not set aside is skipped during a pause, until Resume",
    (status) => {
      const run = launched(TRY, PICK, SHIP);
      ready(run);
      ended(run, { seq: 1, status });
      run.variantSetAside({
        seq: 1,
        outcome: { kind: "failed", reason: "git refused" },
        nextSessionId: null,
        at: LATER,
      });
      run.pause(LATER);

      skipped(run, 1);

      expect(run.status).toBe("waiting");
      expect(run.variantRequest()).toBeNull();
      run.resume({ nextSessionId: null, at: LATER });
      expect(run.variantRequest()).toMatchObject({ kind: "setting-aside" });
    },
  );

  it("sets aside a variant that waited for the user and was ended by them during a pause", () => {
    const run = launched(TALK, PICK, SHIP);
    ready(run);
    run.replyEnded({ seq: 1, marker: false, at: LATER });
    expect(run.status).toBe("waiting");
    run.pause(LATER);

    run.advance({ fromSeq: 1, nextSessionId: null, at: LATER });

    expect(run.stepAt(1)?.status).toBe("success");
    expect(run.variantRequest()).toMatchObject({ kind: "setting-aside" });
  });

  it("skips the whole step once its variants all failed", () => {
    const run = allFailed();

    skipped(run, 2);

    expect(run.stepAt(0)?.skippedAt).toStrictEqual(LATER);
    expect(run.path().stop()).toStrictEqual({ kind: "needs", steps: ["try"] });
  });

  it("goes on with the variants that succeeded when a step stopped on one that failed is skipped", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });
    setAside(run, 1);
    ended(run, { seq: 2, status: "failed" });
    run.variantSetAside({
      seq: 2,
      outcome: { kind: "failed", reason: "git refused" },
      nextSessionId: null,
      at: LATER,
    });
    expect(run.stepAt(0)?.status).toBe("failed");

    expect(run.skipTargetsAt(2)).toEqual([]);
    skipped(run, 2);
    setAside(run, 2);

    expect(run.stepAt(0)).toMatchObject({ status: "success", skippedAt: null });
    expect(run.stepAt(2)?.status).toBe("failed");
    expect(run.currentStep()?.stepId).toBe("pick");
  });

  it("plays the variants left when a step stopped on its first one is skipped", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1, status: "failed" });
    run.variantSetAside({
      seq: 1,
      outcome: { kind: "failed", reason: "git refused" },
      nextSessionId: null,
      at: LATER,
    });

    skipped(run, 1);
    setAside(run, 1);

    expect(run.stepAt(0)?.status).toBe("running");
    expect(run.currentStep()).toMatchObject({ seq: 2, status: "running" });
  });

  it("passes the step as skipped when every variant was skipped", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    for (const seq of [1, 2]) {
      run.interrupt(LATER);
      skipped(run, seq);
      setAside(run, seq);
    }

    expect(run.stepAt(0)?.skippedAt).toStrictEqual(LATER);
    expect(run.path().stop()).toStrictEqual({ kind: "needs", steps: ["try"] });
  });

  it("asks where to go before the last of its variants is skipped, when its next: depends on its answer", () => {
    const run = launched(
      {
        ...TRY,
        route: {
          max: null,
          answer: null,
          next: {
            kind: "table",
            edges: [
              { answer: "ok", to: { kind: "step", id: "pick" } },
              { answer: "failed", to: { kind: "step", id: "ship" } },
            ],
          },
        },
      },
      PICK,
      SHIP,
    );
    ready(run);
    run.interrupt(LATER);
    expect(run.skipTargetsAt(1)).toEqual([]);
    skipped(run, 1);
    setAside(run, 1);
    run.interrupt(LATER);

    expect(run.skipTargetsAt(2)?.map(({ to }) => to)).toEqual(["pick", "ship"]);
    expect(skipped(run, 2)).toBeNull();

    run.skip({ seq: 2, to: "ship", nextSessionId: null, at: LATER });
    setAside(run, 2);

    expect(run.stepAt(0)?.skippedAt).toStrictEqual(LATER);
    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("fails the step, held, when the start snapshot cannot be taken, and asks for it again on Retry", () => {
    const run = launched(TRY, PICK, SHIP);

    run.variantsReady({
      seq: 0,
      outcome: { kind: "failed", reason: "git is missing" },
      nextSessionId: null,
      at: LATER,
    });

    expect(run.stepAt(0)?.status).toBe("failed");
    expect(run.stepAt(0)?.failure).toBe("git is missing");
    expect(run.status).toBe("waiting");
    expect(run.variantPhase()).toBeNull();

    run.rerun({ seq: 0, sessionId: null, at: LATER });

    expect(run.variantPhase()).toStrictEqual({ kind: "starting", seq: 0 });
    expect(run.stepAt(0)?.failure).toBeNull();
  });

  it("asks to keep the variant answered before the next step starts, and goes on once it is kept", () => {
    const run = played();

    const picked = run.answered({
      seq: 3,
      answer: "terse",
      fields: {},
      answerer: PERSON,
      nextSessionId: null,
      at: LATER,
    });

    expect(picked.kind).toBe("held");
    expect(run.currentStep()?.stepId).toBe("pick");
    expect(run.variantPhase()).toStrictEqual({ kind: "keeping", seq: 3 });
    expect(run.keptLabel(3)).toBe("terse");

    const kept = run.variantKept({
      seq: 3,
      outcome: { kind: "kept" },
      nextSessionId: null,
      at: LATER,
    });

    expect(kept.kind).toBe("next");
    expect(run.currentStep()?.stepId).toBe("ship");
    expect(run.variantPhase()).toBeNull();
  });

  it("fails the choose step, held, when the winner does not merge, and keeps it again on Retry", () => {
    const run = played();
    run.answered({
      seq: 3,
      answer: "terse",
      fields: {},
      answerer: PERSON,
      nextSessionId: null,
      at: LATER,
    });

    run.variantKept({
      seq: 3,
      outcome: { kind: "conflict", paths: ["a.txt"] },
      nextSessionId: null,
      at: LATER,
    });

    expect(run.stepAt(3)?.status).toBe("failed");
    expect(run.stepAt(3)?.failure).toBe(
      "The worktree and the kept variant both changed a.txt, so Keep wrote nothing.",
    );
    expect(run.status).toBe("waiting");
    expect(run.variantPhase()).toBeNull();

    run.rerun({ seq: 3, sessionId: null, at: LATER });

    expect(run.variantPhase()).toStrictEqual({ kind: "keeping", seq: 3 });
    expect(run.stepAt(3)?.failure).toBeNull();
  });

  it("asks to set aside and keep from the start snapshot it was given, and from none when the variants share the worktree", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });

    expect(run.variantRequest()).toMatchObject({
      kind: "setting-aside",
      start: "c0",
    });

    const shared = launched(TRY, PICK, SHIP);
    shared.variantsReady({
      seq: 0,
      outcome: { kind: "shared" },
      nextSessionId: null,
      at: LATER,
    });
    ended(shared, { seq: 1 });

    expect(shared.variantRequest()).toMatchObject({
      kind: "setting-aside",
      start: null,
    });
  });

  it("asks to keep a winner played in this run as no kept result", () => {
    const run = played();
    run.answered({
      seq: 3,
      answer: "terse",
      fields: {},
      answerer: PERSON,
      nextSessionId: null,
      at: LATER,
    });

    expect(run.variantRequest()).toMatchObject({
      kind: "keeping",
      start: "c0",
      keptResult: false,
    });
  });

  it("records why a variant could not be set aside on the variant", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });

    run.variantSetAside({
      seq: 1,
      outcome: {
        kind: "failed",
        reason: "Git could not snapshot the worktree.",
      },
      nextSessionId: null,
      at: LATER,
    });

    expect(run.stepAt(1)?.failure).toBe("Git could not snapshot the worktree.");
    expect(run.stepAt(0)?.status).toBe("failed");
  });

  it("ignores an answer from git for a step that is not waiting for it", () => {
    const run = launched(TRY, PICK, SHIP);

    expect(setAside(run, 1).kind).toBe("ignored");
    expect(
      run.variantKept({
        seq: 0,
        outcome: { kind: "kept" },
        nextSessionId: null,
        at: LATER,
      }).kind,
    ).toBe("ignored");
    ready(run);
    expect(ready(run).kind).toBe("ignored");
  });

  it.each(["the end of its reply", "a prompt", "a Next step"])(
    "ignores %s once a variant ended, which is being set aside",
    (late) => {
      const run = launched({ ...forkSkill("try"), ...VARIANTS }, PICK, SHIP);
      run.variantsReady({
        seq: 0,
        outcome: { kind: "start", commit: "c0" },
        nextSessionId: "s-first",
        at: LATER,
      });
      run.replyEnded({ seq: 1, marker: false, at: LATER });
      run.advance({ fromSeq: 1, nextSessionId: null, at: LATER });
      expect(run.status).toBe("running");

      if (late === "a prompt") {
        run.workStarted({ seq: 1, at: LATER });
      } else if (late === "a Next step") {
        run.advance({ fromSeq: 1, nextSessionId: null, at: LATER });
      } else {
        run.replyEnded({ seq: 1, marker: false, at: LATER });
      }

      expect(run.stepAt(1)?.status).toBe("success");
      expect(setAside(run, 1).kind).toBe("next");
    },
  );

  it("gives no session to a step whose variants could not start when it is rerun", () => {
    const run = launched({ ...forkSkill("try"), ...VARIANTS }, PICK, SHIP);
    run.variantsReady({
      seq: 0,
      outcome: { kind: "failed", reason: "git failed" },
      nextSessionId: null,
      at: LATER,
    });

    run.rerun({ seq: 0, sessionId: "session-2", at: LATER });

    expect(run.stepAt(0)?.sessionId).toBeNull();
    expect(run.variantRequest()?.kind).toBe("starting");
  });

  it("does not rerun a skipped choose step whose variants were skipped, on a paused run", () => {
    const run = launched(TRY, PICK, SHIP);
    run.variantsReady({
      seq: 0,
      outcome: { kind: "failed", reason: "git failed" },
      nextSessionId: null,
      at: LATER,
    });
    run.skip({ seq: 0, nextSessionId: null, at: LATER });
    run.pause(LATER);
    run.skip({ seq: 1, nextSessionId: null, at: LATER });
    expect(run.path().stop()).toEqual({ kind: "paused" });

    expect(run.rerun({ seq: 1, sessionId: null, at: LATER })).toBeNull();

    expect(run.status).toBe("waiting");
  });

  it("ends the run at once when it is canceled while a variant is set aside", () => {
    const run = launched(TRY, PICK, SHIP);
    ready(run);
    ended(run, { seq: 1 });

    expect(run.cancel(LATER)).toBe(true);
    expect(run.status).toBe("canceled");
    expect(run.variantPhase()).toBeNull();
  });

  it("plays a foreach: step no choose: step names one item after the other, as before", () => {
    const run = launched({ ...TRY, variantStep: null }, SHIP);

    expect(run.currentStep()?.seq).toBe(1);
    expect(run.variantPhase()).toBeNull();

    ended(run, { seq: 1 });

    expect(run.currentStep()?.seq).toBe(2);
    expect(run.variantPhase()).toBeNull();
  });
});
