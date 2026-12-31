import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSource,
  InputValue,
  SnapshotSkillStep,
  SnapshotStep,
  StepRoute,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantsReady } from "@repo/core/modules/flow/domain/flow/variant.types";
import { MASK } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import type { SkillVersion } from "@repo/core/modules/skill/skill.service";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");

let bed: FlowBed;
let view: FlowRunViewService;

beforeAll(async () => {
  bed = await bootFlows();
  view = bed.module.get(FlowRunViewService);
});

afterAll(async () => {
  await bed.module.close();
});

const UPGRADE: SnapshotStep = {
  kind: "skill",
  mcp: [],
  tools: [],
  agent: null,
  notify: null,
  confirm: false,
  id: "upgrade",
  skill: "upgrade",
  args: "${{ item }}",
  transition: "goes-on",
  model: "opus",
  effort: "high",
  session: "new",
  foreach: "${{ inputs.hosts }}",
  variantStep: null,
  outputs: null,
  route: null,
};

const LATER = new Date("2026-12-01T10:05:00.000Z");

const ENDED = new Date("2026-12-01T10:07:00.000Z");

const AGAIN = new Date("2026-12-01T10:09:00.000Z");

const BACK_TO_BUILD: StepRoute = {
  answer: null,
  max: 2,
  next: {
    kind: "table",
    edges: [
      { answer: "pass", to: { kind: "below" } },
      { answer: "fail", to: { kind: "step", id: "build" } },
    ],
  },
};

function skill(id: string, session: StepSession): SnapshotSkillStep {
  return {
    kind: "skill",
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    confirm: false,
    id,
    skill: id,
    args: null,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session,
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
  };
}

const TEST: SnapshotStep = {
  kind: "script",
  notify: null,
  confirm: false,
  foreach: null,
  variantStep: null,
  id: "test",
  script: {
    level: "project",
    root: "/code/platform",
    path: "scripts/test.sh",
    fingerprint: "f1",
    content: "exit 0\n",
  },
  timeoutMs: 600_000,
  transition: "goes-on",
  outputs: null,
  route: BACK_TO_BUILD,
  secrets: [],
};

function looped(source: FlowSource): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source,
    snapshot: {
      name: "ship",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [],
      steps: [
        skill("build", "new"),
        skill("lint", "reuse"),
        TEST,
        skill("ship", "fork"),
        skill("deploy", "new"),
      ],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: null,
    },
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function playRounds(run: FlowRunAggregate, outcomes: string[]): void {
  for (const outcome of outcomes) {
    for (const _ of ["build", "lint"]) {
      const seq = run.currentStep()?.seq ?? -1;
      run.advance({
        fromSeq: seq,
        nextSessionId: `session-${String(seq + 1)}`,
        at: LATER,
      });
    }
    const seq = run.currentStep()?.seq ?? -1;
    run.scriptEnded({
      seq,
      status: "success",
      outputs: { outcome },
      nextSessionId: `session-${String(seq + 1)}`,
      at: LATER,
    });
  }
}

function launchedWith(
  hosts: InputValue,
  skillVersions: SkillVersion[] = [],
): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "upgrade" },
    source: { kind: "working-tree" },
    snapshot: {
      name: "upgrade",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs: [hosts],
      steps: [UPGRADE],
      launch: null,
      skills: null,
      brought: [],
      skillVersions,
      toolTrust: null,
      outside: null,
    },
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function versionsOf(run: FlowRunAggregate) {
  return view
    .of(run, { seq: 1, parent: null })
    .steps.map((step) => step.kind === "skill" && step.version);
}

function playBuild(
  run: FlowRunAggregate,
  { outputs, outcome }: { outputs: Record<string, string>; outcome: string },
): void {
  const seq = run.currentStep()?.seq ?? -1;
  for (const [key, value] of Object.entries(outputs)) {
    run.recordOutput({ seq, output: { key, value }, at: LATER });
  }
  run.advance({ fromSeq: seq, nextSessionId: null, at: LATER });
  run.scriptEnded({
    seq: seq + 1,
    status: "success",
    outputs: { outcome },
    nextSessionId: `session-${String(seq + 2)}`,
    at: LATER,
  });
}

function subOf(run: FlowRunAggregate, children: FlowRunAggregate[]) {
  return view
    .node(run, { runs: [run], children })
    .steps.map(({ stepId, sub }) => ({ stepId, sub }));
}

describe("FlowRunViewService", () => {
  it("labels each item run of a task's run with its item", () => {
    const run = launchedWith({
      name: "hosts",
      value: "alpha\nbeta",
      type: "text",
      secret: false,
    });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.map(({ item }) => item),
    ).toEqual([{ index: 0, count: 2, label: "alpha" }]);
  });

  it("tells the version of the skill a step runs, the one its item names, and none for a run that kept no skill", () => {
    const hosts: InputValue = {
      name: "hosts",
      value: JSON.stringify([{ skill: "patch" }, {}]),
      type: "text",
      secret: false,
    };
    const patch: SkillVersion = {
      skill: "patch",
      level: "project",
      digest: "3fa9c1b7e2",
    };
    expect(versionsOf(launchedWith(hosts, [patch]))).toEqual([patch]);
    expect(versionsOf(launchedWith(hosts))).toEqual([null]);
  });

  it("masks the label of an item run whose list reads a secret", () => {
    const run = launchedWith({
      name: "hosts",
      value: "alpha\nbeta",
      type: "text",
      secret: true,
    });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.map(({ item }) => item),
    ).toEqual([{ index: 0, count: 2, label: MASK }]);
  });

  it("lists every step of the run's flow with its step runs in order, its session mode, its max: and the answer that routed each step run", () => {
    const run = looped({ kind: "working-tree" });
    playRounds(run, ["fail", "pass"]);

    const steps = view.steps(run);

    expect(steps).toMatchObject({
      startedAt: LAUNCHED.toISOString(),
      source: { kind: "working-tree" },
    });
    expect(
      steps.steps.map(({ id, status, session, max, stepRuns: played }) => ({
        id,
        status,
        session,
        max,
        stepRuns: played.map(({ seq, round, answer }) => ({
          seq,
          round,
          answer,
        })),
      })),
    ).toEqual([
      {
        id: "build",
        status: "success",
        session: "new",
        max: null,
        stepRuns: [
          { seq: 0, round: 0, answer: null },
          { seq: 3, round: 1, answer: null },
        ],
      },
      {
        id: "lint",
        status: "success",
        session: "reuse",
        max: null,
        stepRuns: [
          { seq: 1, round: 0, answer: null },
          { seq: 4, round: 1, answer: null },
        ],
      },
      {
        id: "test",
        status: "success",
        session: null,
        max: 2,
        stepRuns: [
          { seq: 2, round: 0, answer: "fail" },
          { seq: 5, round: 1, answer: "pass" },
        ],
      },
      {
        id: "ship",
        status: "running",
        session: "fork",
        max: null,
        stepRuns: [{ seq: 6, round: 0, answer: null }],
      },
      { id: "deploy", status: null, session: "new", max: null, stepRuns: [] },
    ]);
    expect(steps.steps[0]?.stepRuns[0]).toMatchObject({
      startedAt: LAUNCHED.toISOString(),
      endedAt: LATER.toISOString(),
      target: { kind: "session", sessionId: "session-0" },
    });
    expect(steps.steps[3]?.stepRuns[0]?.endedAt).toBeNull();
  });

  it("gives the run the task's agent, and each step and step run its own: the task's for a skill step naming none, Codex for one naming it, none for a script", () => {
    const run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      key: "r1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "ship",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        steps: [
          skill("build", "new"),
          { ...skill("review", "new"), agent: "codex" },
          { ...TEST, route: null },
        ],
        launch: null,
        outside: null,
      },
      at: LAUNCHED,
    });
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: LATER });
    run.advance({ fromSeq: 1, nextSessionId: null, at: LATER });

    const node = view.node(run, { runs: [run], children: [] });
    const { steps } = view.steps(run);

    expect(node.agent).toBe("claude");
    expect(node.steps.map(({ stepId, agent }) => [stepId, agent])).toEqual([
      ["build", "claude"],
      ["review", "codex"],
      ["test", null],
    ]);
    expect(
      steps.map(({ id, agent, stepRuns }) => [
        id,
        agent,
        stepRuns.map((stepRun) => stepRun.agent),
      ]),
    ).toEqual([
      ["build", "claude", ["claude"]],
      ["review", "codex", ["codex"]],
      ["test", null, [null]],
    ]);
  });

  it("gives each step what it calls and every next: edge of the frozen flow, marking the edges the run took", () => {
    const run = looped({ kind: "working-tree" });
    playRounds(run, ["fail", "pass"]);

    expect(
      view.steps(run).steps.map(({ id, does, next }) => ({ id, does, next })),
    ).toEqual([
      {
        id: "build",
        does: "build",
        next: [{ answer: null, to: "lint", taken: true }],
      },
      {
        id: "lint",
        does: "lint",
        next: [{ answer: null, to: "test", taken: true }],
      },
      {
        id: "test",
        does: "test",
        next: [
          { answer: "pass", to: "ship", taken: true },
          { answer: "fail", to: "build", taken: true },
        ],
      },
      {
        id: "ship",
        does: "ship",
        next: [{ answer: null, to: "deploy", taken: false }],
      },
      {
        id: "deploy",
        does: "deploy",
        next: [{ answer: null, to: null, taken: false }],
      },
    ]);
  });

  it("marks the edge to the end taken once the run is over", () => {
    const run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      key: "r1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "one" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "one",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        steps: [skill("only", "new")],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at: LAUNCHED,
    });
    run.saved();
    run.replyEnded({ seq: 0, marker: true, at: LATER });

    expect(run.status).toBe("success");
    expect(view.steps(run).steps[0]?.next).toEqual([
      { answer: null, to: null, taken: true },
    ]);
  });

  it.each([
    { kind: "base" as const, ref: "origin/main", commit: "c0ffee" },
    { kind: "working-tree" as const },
  ])("says where a run was launched from: $kind", (source) => {
    expect(view.steps(looped(source)).source).toEqual(source);
  });

  describe("with outputs", () => {
    const PR_STATUS = {
      level: "project" as const,
      root: "/code/platform",
      path: "scripts/pr-status.sh",
      fingerprint: "f2",
      content: "echo '{}'\n",
    };

    function shipped(): FlowRunAggregate {
      const run = FlowRunAggregate.start({
        id: "run-1",
        taskId: "task-1",
        parent: null,
        sessionId: "session-0",
        ref: { level: "project", repoPath: "/code/platform", name: "ship" },
        source: { kind: "working-tree" },
        snapshot: {
          name: "ship",
          argument: "",
          argumentSecret: false,
          labels: [],
          inputs: [],
          steps: [
            {
              ...skill("build", "new"),
              outputs: [
                {
                  key: "pr_url",
                  type: "url",
                  required: true,
                  secret: false,
                  refresh: PR_STATUS,
                  show: true,
                },
                {
                  key: "notes",
                  type: "text",
                  required: false,
                  secret: false,
                  refresh: null,
                  show: false,
                },
                {
                  key: "token",
                  type: "text",
                  required: false,
                  secret: true,
                  refresh: null,
                  show: true,
                },
              ],
            },
            TEST,
            skill("ship", "new"),
          ],
          launch: null,
          skills: null,
          brought: [],
          skillVersions: [],
          toolTrust: null,
          outside: null,
        },
        at: LAUNCHED,
      });
      run.saved();
      return run;
    }

    it("lists each declared output a step run recorded under it, never a secret one nor an undeclared one", () => {
      const run = shipped();
      playBuild(run, {
        outputs: {
          pr_url: "https://example.test/pr/1",
          notes: "draft",
          token: "hunter2",
        },
        outcome: "fail",
      });
      playBuild(run, {
        outputs: { pr_url: "https://example.test/pr/2" },
        outcome: "pass",
      });

      const build = view.steps(run).steps[0];

      expect(
        build?.stepRuns.map(({ round, outputs }) => [round, outputs]),
      ).toEqual([
        [
          0,
          [
            {
              key: "pr_url",
              value: "https://example.test/pr/1",
              type: "url",
              refresh: "scripts/pr-status.sh",
              show: true,
            },
            {
              key: "notes",
              value: "draft",
              type: "text",
              refresh: null,
              show: false,
            },
          ],
        ],
        [
          1,
          [
            {
              key: "pr_url",
              value: "https://example.test/pr/2",
              type: "url",
              refresh: "scripts/pr-status.sh",
              show: true,
            },
          ],
        ],
      ]);
      expect(
        view.steps(run).steps[1]?.stepRuns.map(({ outputs }) => outputs),
      ).toEqual([[], []]);
    });

    it("gives the task the outputs of each step's last play, in the flow's order, with the step run they came from", () => {
      const run = shipped();
      playBuild(run, {
        outputs: { pr_url: "https://example.test/pr/1", notes: "draft" },
        outcome: "fail",
      });
      playBuild(run, {
        outputs: { pr_url: "https://example.test/pr/2" },
        outcome: "pass",
      });

      expect(view.node(run, { runs: [run], children: [] }).outputs).toEqual([
        {
          seq: 2,
          stepId: "build",
          stepIndex: 0,
          key: "pr_url",
          value: "https://example.test/pr/2",
          type: "url",
          refresh: "scripts/pr-status.sh",
          show: true,
        },
      ]);
    });

    it("finds the frozen refresh: script and the value of one output of a step run, never for an output without one", () => {
      const run = shipped();
      playBuild(run, {
        outputs: {
          pr_url: "https://example.test/pr/1",
          notes: "draft",
          token: "x",
        },
        outcome: "fail",
      });

      expect(view.refresher(run, { seq: 0, key: "pr_url" })).toEqual({
        taskId: "task-1",
        script: PR_STATUS,
        value: "https://example.test/pr/1",
      });
      expect(view.refresher(run, { seq: 0, key: "notes" })).toBeNull();
      expect(view.refresher(run, { seq: 0, key: "token" })).toBeNull();
      expect(view.refresher(run, { seq: 1, key: "pr_url" })).toBeNull();
      expect(view.refresher(run, { seq: 9, key: "pr_url" })).toBeNull();
    });

    it("gives the task the outputs of every item run of a foreach step's last play", () => {
      const run = launchedWith({
        name: "hosts",
        value: "alpha\nbeta",
        type: "text",
        secret: false,
      });
      const upgraded = FlowRunAggregate.start({
        id: run.id,
        taskId: run.taskId,
        parent: null,
        sessionId: "session-0",
        ref: run.ref,
        source: { kind: "working-tree" },
        snapshot: {
          ...run.snapshot,
          steps: [
            {
              ...UPGRADE,
              outputs: [
                {
                  key: "report",
                  type: "url",
                  required: false,
                  secret: false,
                  refresh: null,
                  show: true,
                },
              ],
            },
          ],
        },
        at: LAUNCHED,
      });
      for (const host of ["alpha", "beta"]) {
        const seq = upgraded.currentStep()?.seq ?? -1;
        upgraded.recordOutput({
          seq,
          output: { key: "report", value: `https://example.test/${host}` },
          at: LATER,
        });
        upgraded.advance({
          fromSeq: seq,
          nextSessionId: `session-${host}`,
          at: LATER,
        });
      }

      expect(
        view
          .node(upgraded, { runs: [upgraded], children: [] })
          .outputs.map(({ seq, value }) => [seq, value]),
      ).toEqual([
        [1, "https://example.test/alpha"],
        [2, "https://example.test/beta"],
      ]);
    });
  });
});

describe("FlowRunViewService, a suspended step", () => {
  const DECIDE: SnapshotStep = {
    kind: "ask",
    notify: null,
    id: "decide",
    question: "Round ${{ loop.round }}: which scope?",
    fields: [
      {
        name: "scope",
        type: "choice",
        label: "Scope",
        required: true,
        options: ["api", "web"],
      },
    ],
    transition: "goes-on",
    foreach: null,
    outputs: null,
    route: null,
  };

  function suspended(): FlowRunAggregate {
    const run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      key: "r1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "ship",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        steps: [
          skill("build", "new"),
          DECIDE,
          {
            ...skill("deploy", "new"),
            args: "${{ steps.decide.answer.scope }}",
            confirm: true,
          },
        ],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at: LAUNCHED,
    });
    run.advance({ fromSeq: 0, nextSessionId: null, at: LATER });
    return run;
  }

  it("shows the question of an ask step, filled, with its fields and its buttons", () => {
    const run = suspended();

    expect(view.of(run, { seq: 1, parent: null }).suspension).toEqual({
      kind: "ask",
      notify: null,
      question: "Round 0: which scope?",
      fields: DECIDE.kind === "ask" ? DECIDE.fields : [],
      buttons: ["ok"],
      continues: true,
    });
    expect(view.of(run, { seq: 0, parent: null }).suspension).toBeNull();
  });

  it("shows what a step waiting for approval will send, then nothing once the run is over", () => {
    const run = suspended();
    run.answered({
      answerer: PERSON,
      seq: 1,
      answer: "ok",
      fields: { scope: "web" },
      nextSessionId: null,
      at: LATER,
    });

    expect(view.suspensionOf(run, 2)).toEqual({
      kind: "approval",
      payload: [
        "/deploy [steps.decide.answer.scope]",
        "",
        "decide.scope: web",
      ].join("\n"),
      notify: null,
    });

    run.rejected({ answerer: PERSON, seq: 2, at: LATER });

    expect(view.suspensionOf(run, 2)).toBeNull();
  });
});

function launched(
  steps: SnapshotStep[],
  outcome: VariantsReady = { kind: "start", commit: "c0" },
): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: null,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "try-ab" },
    source: { kind: "working-tree" },
    snapshot: {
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
    },
    at: LAUNCHED,
  });
  run.variantsReady({
    seq: 0,
    outcome,
    nextSessionId: "session-1",
    at: LATER,
  });
  run.saved();
  return run;
}

function playedOver(run: FlowRunAggregate, seq: number): void {
  run.advance({ fromSeq: seq, nextSessionId: null, at: LATER });
  run.variantSetAside({
    seq,
    outcome: { kind: "set-aside" },
    nextSessionId: `session-${String(seq + 1)}`,
    at: LATER,
  });
}

function variantsOf(run: FlowRunAggregate) {
  return view
    .node(run, { runs: [run], children: [] })
    .steps.map(({ seq, variants }) => ({
      seq,
      variants: variants?.map(({ label, status, kept, seq: at }) => ({
        label,
        status,
        kept,
        seq: at,
      })),
    }));
}

describe("FlowRunViewService, the variants of a step", () => {
  const TRY: SnapshotSkillStep = {
    ...skill("try", "new"),
    foreach:
      '[{"label": "careful"}, {"label": "terse", "skill": "terse-plan", "model": "haiku", "budget": {"tokens": 1000}}, {"label": "deep"}]',
    variantStep: {
      keep: "artifacts",
      state: [],
      budget: { minutes: 30, tokens: 400_000 },
      workspace: "shared",
    },
  };
  const PICK: SnapshotStep = {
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

  it("lists every variant of the frozen list on each of its item runs, the ones not played yet queued, each with its skill, model, rank and folder", () => {
    const run = launched([TRY, PICK]);
    const EACH = { minutes: 30, tokens: 400_000 };

    expect(view.node(run, { runs: [run], children: [] }).steps).toEqual([
      expect.objectContaining({
        seq: 1,
        variants: [
          {
            label: "careful",
            rank: 1,
            status: "running",
            kept: null,
            skill: "try",
            model: "opus",
            dir: ".verdikt/runs/r1/try/careful",
            documents: "variants/careful",
            seq: 1,
            budget: EACH,
            budgetReached: false,
            failure: null,
            worktree: null,
          },
          {
            label: "terse",
            rank: 2,
            status: null,
            kept: null,
            skill: "terse-plan",
            model: "haiku",
            dir: ".verdikt/runs/r1/try/terse",
            documents: "variants/terse",
            seq: null,
            budget: { minutes: null, tokens: 1000 },
            budgetReached: false,
            failure: null,
            worktree: null,
          },
          {
            label: "deep",
            rank: 3,
            status: null,
            kept: null,
            skill: "try",
            model: "opus",
            dir: ".verdikt/runs/r1/try/deep",
            documents: "variants/deep",
            seq: null,
            budget: EACH,
            budgetReached: false,
            failure: null,
            worktree: null,
          },
        ],
      }),
    ]);
  });

  it("names the step whose variants a choose step picks among", () => {
    const run = launched([TRY, PICK]);

    expect(view.of(run, { seq: 1, parent: null }).steps[1]).toMatchObject({
      kind: "choose",
      id: "pick",
      variants: "try",
    });
  });

  it("marks a variant that reached its budget, never what it spent", () => {
    const run = launched([TRY, PICK]);
    run.budgetReached({ seq: 1, nextSessionId: "session-2", at: LATER });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.at(0)
        ?.variants?.map(({ label, budgetReached }) => ({
          label,
          budgetReached,
        })),
    ).toEqual([
      { label: "careful", budgetReached: true },
      { label: "terse", budgetReached: false },
      { label: "deep", budgetReached: false },
    ]);
  });

  it("says why a variant could not be set aside on that variant alone", () => {
    const run = launched([TRY, PICK]);
    run.advance({ fromSeq: 1, nextSessionId: null, at: LATER });
    run.variantSetAside({
      seq: 1,
      outcome: {
        kind: "failed",
        reason: "The files of the variant could not be set aside.",
      },
      nextSessionId: null,
      at: LATER,
    });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.at(0)
        ?.variants?.map(({ label, failure }) => ({ label, failure })),
    ).toEqual([
      {
        label: "careful",
        failure: "The files of the variant could not be set aside.",
      },
      { label: "terse", failure: null },
      { label: "deep", failure: null },
    ]);
    expect(
      view.node(run, { runs: [run], children: [] }).steps.at(0)?.keepFailure,
    ).toBeNull();
  });

  it("says why no variant started on the first variant, when the task's worktree could not be made", () => {
    const run = launched([TRY, PICK], {
      kind: "failed",
      reason: "The task's worktree could not be made, so no variant started.",
    });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.map(({ seq, status, variants }) => ({
          seq,
          status,
          variants: variants?.map(({ label, status: played, failure }) => ({
            label,
            status: played,
            failure,
          })),
        })),
    ).toEqual([
      {
        seq: 0,
        status: "failed",
        variants: [
          {
            label: "careful",
            status: null,
            failure:
              "The task's worktree could not be made, so no variant started.",
          },
          { label: "terse", status: null, failure: null },
          { label: "deep", status: null, failure: null },
        ],
      },
    ]);
  });

  it("says why the Keep wrote nothing on the step that keeps the variants, naming the paths both changed", () => {
    const run = launched([TRY, PICK]);
    playedOver(run, 1);
    playedOver(run, 2);
    playedOver(run, 3);
    run.answered({
      seq: 4,
      answer: "terse",
      fields: {},
      answerer: PERSON,
      nextSessionId: null,
      at: LATER,
    });
    run.variantKept({
      seq: 4,
      outcome: { kind: "conflict", paths: ["a.ts", "b.ts"] },
      nextSessionId: null,
      at: LATER,
    });

    expect(
      view
        .node(run, { runs: [run], children: [] })
        .steps.map(({ seq, keepFailure }) => ({ seq, keepFailure })),
    ).toEqual([
      { seq: 1, keepFailure: null },
      { seq: 2, keepFailure: null },
      { seq: 3, keepFailure: null },
      {
        seq: 4,
        keepFailure:
          "The worktree and the kept variant both changed a.ts, b.ts, so Keep wrote nothing.",
      },
    ]);
  });

  it("marks the variant kept and the others not kept once the choice is kept, and lists no variants on an ordinary foreach step", () => {
    const run = launched([
      TRY,
      PICK,
      { ...skill("ship", "new"), foreach: "a\nb" },
    ]);
    playedOver(run, 1);
    playedOver(run, 2);
    playedOver(run, 3);
    run.answered({
      seq: 4,
      answer: "terse",
      fields: {},
      answerer: PERSON,
      nextSessionId: null,
      at: LATER,
    });

    expect(variantsOf(run).at(0)?.variants).toEqual([
      { label: "careful", status: "success", kept: null, seq: 1 },
      { label: "terse", status: "success", kept: null, seq: 2 },
      { label: "deep", status: "success", kept: null, seq: 3 },
    ]);

    run.variantKept({
      seq: 4,
      outcome: { kind: "kept" },
      nextSessionId: "session-6",
      at: LATER,
    });

    expect(variantsOf(run)).toEqual([
      {
        seq: 1,
        variants: [
          { label: "careful", status: "success", kept: "not-kept", seq: 1 },
          { label: "terse", status: "success", kept: "kept", seq: 2 },
          { label: "deep", status: "success", kept: "not-kept", seq: 3 },
        ],
      },
      expect.objectContaining({ seq: 2 }),
      expect.objectContaining({ seq: 3 }),
      { seq: 4, variants: undefined },
      { seq: 6, variants: undefined },
    ]);
    expect(
      view.node(run, { runs: [run], children: [] }).steps.at(-1)?.variants,
    ).toBeNull();
  });
});

describe("FlowRunViewService, a flow: step", () => {
  const FINAL: SnapshotStep = {
    kind: "flow",
    id: "final",
    flow: {
      ref: { level: "project", repoPath: "/code/platform", name: "final" },
      source: { kind: "working-tree" },
      inputs: [],
      skillVersions: [],
      toolTrust: null,
      requires: [],
      steps: [skill("open-pr", "new"), skill("tell", "new")],
    },
    argument: null,
    transition: "goes-on",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    notify: null,
  };

  function parentRun(final: SnapshotStep): FlowRunAggregate {
    const run = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      key: "r1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "ship",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [
          {
            name: "variants",
            value: "careful\nterse",
            type: "list",
            secret: false,
          },
        ],
        steps: [skill("build", "new"), final, skill("deploy", "new")],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at: LAUNCHED,
    });
    run.advance({ fromSeq: 0, nextSessionId: null, at: LATER });
    run.saved();
    return run;
  }

  function childOf(
    { id, seq }: { id: string; seq: number },
    at: Date,
  ): FlowRunAggregate {
    const child = FlowRunAggregate.start({
      id,
      taskId: "task-1",
      key: null,
      parent: { runId: "run-1", seq },
      sessionId: `${id}-session-0`,
      ref: { level: "project", repoPath: "/code/platform", name: "final" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "final",
        argument: "",
        argumentSecret: false,
        labels: [],
        inputs: [],
        steps: [skill("open-pr", "new"), skill("tell", "new")],
        launch: null,
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at,
    });
    child.saved();
    return child;
  }

  it("describes the child run a flow: step plays, with its steps, while it runs", () => {
    const run = parentRun(FINAL);
    const child = childOf({ id: "run-2", seq: 1 }, LATER);

    expect(subOf(run, [child])).toEqual([
      { stepId: "build", sub: null },
      {
        stepId: "final",
        sub: {
          runId: "run-2",
          flowName: "final",
          status: "running",
          stop: null,
          paused: false,
          stepIndex: 0,
          stepCount: 2,
          steps: [
            {
              seq: 0,
              stepId: "open-pr",
              round: 0,
              looped: false,
              earlierSessionIds: [],
              status: "running",
              target: { kind: "session", sessionId: "run-2-session-0" },
              item: null,
              kept: false,
              variants: null,
              keepFailure: null,
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              agent: "claude",

              workflow: null,
            },
          ],
        },
      },
    ]);
  });

  it("says whether the child run of a flow: step, or the run itself, is paused", () => {
    const run = parentRun(FINAL);
    const child = childOf({ id: "run-2", seq: 1 }, LATER);
    const shown = () => {
      const node = view.node(run, { runs: [run], children: [child] });
      return { run: node.paused, sub: node.steps[1]?.sub?.paused };
    };

    expect(shown()).toEqual({ run: false, sub: false });
    child.pause(ENDED);
    expect(shown()).toEqual({ run: false, sub: true });
    run.pause(ENDED);
    expect(shown()).toEqual({ run: true, sub: true });
  });

  it("says why the child run of a flow: step, or the run itself, waits", () => {
    const run = parentRun(FINAL);
    const child = childOf({ id: "run-2", seq: 1 }, LATER);
    const shown = () => {
      const node = view.node(run, { runs: [run], children: [child] });
      return { run: node.stop, sub: node.steps[1]?.sub?.stop };
    };

    expect(shown()).toEqual({ run: null, sub: null });
    child.pause(ENDED);
    child.advance({ fromSeq: 0, nextSessionId: null, at: ENDED });
    expect(shown()).toEqual({ run: null, sub: { kind: "paused" } });
    run.childEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });
    expect(shown().run).toEqual({ kind: "failed" });
  });

  it("describes the last child run of the step once it is over, and none for a step whose child has not started", () => {
    const run = parentRun(FINAL);
    const first = childOf({ id: "run-2", seq: 1 }, LAUNCHED);
    const last = childOf({ id: "run-3", seq: 1 }, LATER);
    last.advance({ fromSeq: 0, nextSessionId: "run-3-session-1", at: LATER });
    last.cancel(LATER);

    expect(subOf(run, [first, last])[1]?.sub).toMatchObject({
      runId: "run-3",
      status: "canceled",
      steps: [{ stepId: "open-pr" }, { stepId: "tell" }],
    });
    expect(subOf(run, [])[1]?.sub).toBeNull();
  });

  it("describes the new child run of a flow: step run again, not the failed one", () => {
    const run = parentRun(FINAL);
    const failed = childOf({ id: "run-2", seq: 1 }, LATER);
    run.childEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });
    run.rerun({ seq: 1, sessionId: null, at: AGAIN });
    const again = childOf({ id: "run-3", seq: 1 }, AGAIN);

    expect(subOf(run, [again, failed])[1]?.sub).toMatchObject({
      runId: "run-3",
      status: "running",
    });
  });

  it("counts a step run again from its last start, not from its first one", () => {
    const run = parentRun(FINAL);
    run.childEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: {},
      at: ENDED,
    });
    run.rerun({ seq: 1, sessionId: null, at: AGAIN });

    expect(view.steps(run).steps[1]?.stepRuns[0]).toMatchObject({
      startedAt: AGAIN.toISOString(),
      endedAt: null,
    });
  });

  it("describes the child run of each item of a flow: step with a foreach:", () => {
    const run = parentRun({ ...FINAL, foreach: "${{ inputs.variants }}" });
    const careful = childOf({ id: "run-2", seq: 2 }, LATER);

    expect(
      view
        .node(run, { runs: [run], children: [careful] })
        .steps.map(({ item, sub }) => ({
          item: item?.label,
          runId: sub?.runId ?? null,
        })),
    ).toEqual([
      { item: undefined, runId: null },
      { item: "careful", runId: "run-2" },
    ]);
  });

  it("says whether a flow: step plays its sub-flow once per item of a foreach:", () => {
    const once = parentRun(FINAL);
    const each = parentRun({ ...FINAL, foreach: "${{ inputs.variants }}" });

    expect(view.of(once, { seq: 1, parent: null }).steps[1]).toMatchObject({
      kind: "flow",
      foreach: false,
    });
    expect(view.of(each, { seq: 1, parent: null }).steps[1]).toMatchObject({
      kind: "flow",
      foreach: true,
    });
  });

  it("tells a sub-step's detail the run, the step and the place of the flow: step it plays in", () => {
    const run = parentRun(FINAL);
    const child = childOf({ id: "run-2", seq: 1 }, LATER);

    expect(view.of(child, { seq: 0, parent: run }).parent).toEqual({
      runId: "run-1",
      seq: 1,
      flowName: "ship",
      stepId: "final",
      stepIndex: 1,
      stepCount: 3,
    });
    expect(view.of(run, { seq: 1, parent: null }).parent).toBeNull();
  });
});
