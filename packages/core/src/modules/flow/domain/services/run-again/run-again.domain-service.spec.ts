import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { InputReachDomainService } from "@repo/core/modules/flow/domain/services/input-reach/input-reach.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { RunAgainDomainService } from "@repo/core/modules/flow/domain/services/run-again/run-again.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { frozenToolStep } from "@repo/core/test-utils/tool-step-testing";
import { describe, expect, it } from "vitest";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const ENDED = new Date("2026-12-01T10:05:00.000Z");

const references = new FlowReferenceDomainService();
const service = new RunAgainDomainService(
  references,
  new ItemOverrideDomainService(
    references,
    new VariantStepDomainService(),
    new StepAgentDomainService(),
  ),
  new InputReachDomainService(references),
);

function script(
  id: string,
  { content = "exit 0\n", root = "/code/platform" } = {},
): FrozenStep {
  return {
    kind: "script",
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root,
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content,
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
    notify: null,
  };
}

function skill(
  id: string,
  session: SnapshotSkillStep["session"],
): SnapshotStep {
  return {
    kind: "skill",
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
    confirm: false,
    notify: null,
    mcp: [],
    tools: [],
    agent: null,
  };
}

const PLAN = {
  ...script("plan"),
  foreach: "${{ inputs.variants }}",
} as SnapshotStep;

const PICK: SnapshotChooseStep = {
  kind: "choose",
  id: "pick",
  variants: "plan",
  question: "Which plan do we keep?",
  judge: null,
  decides: false,
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: null,
  notify: null,
};

function snapshotOf(steps: SnapshotStep[], variants = "A"): FlowSnapshot {
  return {
    name: "ship",
    argument: "Add billing",
    argumentSecret: false,
    labels: [],
    inputs: [
      { name: "variants", value: variants, type: "list", secret: false },
    ],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
}

function ranThrough(
  snapshot: FlowSnapshot,
  failing: string | null = null,
): FlowRunAggregate {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: null,
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  while (!run.isOver()) {
    const current = run.currentStep();
    if (current === null || !current.isIn("running")) {
      break;
    }
    const fails = current.stepId === failing;
    const ended = {
      seq: current.seq,
      status: fails ? ("failed" as const) : ("success" as const),
      outputs: { done: `${current.stepId}-${String(current.seq)}` },
      nextSessionId: null,
      at: ENDED,
    };
    const kind = snapshot.steps.find(({ id }) => id === current.stepId)?.kind;
    if (kind === "flow") {
      run.childEnded(ended);
    } else if (kind === "skill") {
      run.advance({ fromSeq: current.seq, nextSessionId: null, at: ENDED });
    } else {
      run.scriptEnded(ended);
    }
    if (fails) {
      run.cancel(ENDED);
    }
  }
  return run;
}

function subFlow(
  id: string,
  { content = "exit 0\n", commit = "abc1234" } = {},
): SnapshotStep {
  return {
    kind: "flow",
    variantStep: null,
    id,
    flow: {
      ref: { level: "project", repoPath: "/code/platform", name: id },
      source: { kind: "base", ref: "origin/main", commit },
      inputs: [],
      skillVersions: [],
      toolTrust: null,
      requires: [],
      steps: [script("tag", { content })],
    },
    argument: null,
    transition: "goes-on",
    foreach: null,
    outputs: null,
    route: null,
    notify: null,
  };
}

function listOf(snapshot: FlowSnapshot): string | undefined {
  return snapshot.inputs.find(({ name }) => name === "variants")?.value;
}

const find = (fingerprint: string) =>
  frozenToolStep("find", {
    tool: { name: "clients/find", level: "project", fingerprint },
  });
const review = (fingerprint: string): SnapshotStep => ({
  ...(skill("review", "new") as SnapshotSkillStep),
  tools: [
    {
      name: "clients",
      versions: [{ name: "clients/find", level: "project", fingerprint }],
    },
  ],
});
const keptWith = (before: SnapshotStep, after: SnapshotStep) =>
  service
    .modified(ranThrough(snapshotOf([before, script("ship")])), {
      next: snapshotOf([after, script("ship", { content: "echo shipped\n" })]),
    })
    .rows.map(({ kept }) => kept);

describe("RunAgainDomainService, a run again with a modified flow", () => {
  const FIRST = snapshotOf([
    script("research"),
    script("review"),
    script("ship"),
  ]);

  it("keeps the leading steps whose definition did not change, and runs again from the first one that did", () => {
    const plan = service.modified(ranThrough(FIRST), {
      next: snapshotOf([
        script("research"),
        script("review", { content: "exit 1\n" }),
        script("ship"),
      ]),
    });

    expect(plan.rows).toEqual([
      { stepId: "research", kept: true, reason: "unchanged" },
      { stepId: "review", kept: false, reason: "changed" },
      { stepId: "ship", kept: false, reason: "after" },
    ]);
    expect(plan.start?.kept.map(({ seq }) => seq)).toEqual([0]);
    expect(plan.start?.index).toBe(1);
  });

  it("compares a frozen script by its content, not by the checkout it was read in", () => {
    const plan = service.modified(ranThrough(FIRST), {
      next: snapshotOf([
        script("research", { root: "/elsewhere" }),
        script("review"),
        script("ship", { content: "echo shipped\n" }),
      ]),
    });

    expect(plan.rows.map(({ kept }) => kept)).toEqual([true, true, false]);
    expect(plan.start?.index).toBe(2);
  });

  it("runs a tool step again once its tool or its values changed, and a skill step once a tool it names did", () => {
    expect(keptWith(find("f1"), find("f1"))).toEqual([true, false]);
    expect(keptWith(find("f1"), find("f2"))).toEqual([false, false]);
    expect(
      keptWith(find("f1"), {
        ...find("f1"),
        given: { kind: "named", values: { client: "Ada" } },
      }),
    ).toEqual([false, false]);
    expect(keptWith(review("f1"), review("f2"))).toEqual([false, false]);
  });

  it("compares a step by its definition, whatever the order its keys were stored in", () => {
    const research = script("research");
    const stored = Object.fromEntries(
      Object.entries(research).toReversed(),
    ) as SnapshotStep;

    const plan = service.modified(ranThrough(FIRST), {
      next: snapshotOf([
        stored,
        script("review"),
        script("ship", { content: "echo shipped\n" }),
      ]),
    });

    expect(plan.rows.map(({ kept }) => kept)).toEqual([true, true, false]);
  });

  it("runs again a new step put between kept steps and every step after it", () => {
    const plan = service.modified(ranThrough(FIRST), {
      next: snapshotOf([
        script("research"),
        script("lint"),
        script("review"),
        script("ship"),
      ]),
    });

    expect(plan.rows).toEqual([
      { stepId: "research", kept: true, reason: "unchanged" },
      { stepId: "lint", kept: false, reason: "new" },
      { stepId: "review", kept: false, reason: "after" },
      { stepId: "ship", kept: false, reason: "after" },
    ]);
    expect(plan.start?.index).toBe(1);
  });

  it("runs again the step that did not succeed in the earlier run", () => {
    const plan = service.modified(ranThrough(FIRST, "review"), { next: FIRST });

    expect(plan.rows.map(({ reason }) => reason)).toEqual([
      "unchanged",
      "unfinished",
      "after",
    ]);
    expect(plan.start?.index).toBe(1);
  });

  it("has nothing to start when every step is kept and the flow ends after them", () => {
    const plan = service.modified(ranThrough(FIRST), { next: FIRST });

    expect(plan.rows.every(({ kept }) => kept)).toBe(true);
    expect(plan.start).toBeNull();
  });

  it("keeps the steps before the first one an input given another value reaches", () => {
    const flow = snapshotOf([
      frozenToolStep("research"),
      script("bill"),
      frozenToolStep("send"),
    ]);

    const plan = service.modified(ranThrough(flow), {
      next: flow,
      moved: ["client"],
    });

    expect(plan.rows).toEqual([
      { stepId: "research", kept: true, reason: "unchanged" },
      { stepId: "bill", kept: false, reason: "input" },
      { stepId: "send", kept: false, reason: "after" },
    ]);
    expect(plan.start?.index).toBe(1);
  });

  it("plays every step when the input reaches only a step the earlier run did not play", () => {
    const flow = snapshotOf([
      {
        ...frozenToolStep("research"),
        route: {
          answer: null,
          next: { kind: "jump", to: { kind: "end" } },
          max: null,
        },
      },
      script("bill"),
    ]);

    const plan = service.modified(ranThrough(flow), {
      next: flow,
      moved: ["client"],
    });

    expect(plan.rows.map(({ kept }) => kept)).toEqual([false, false]);
    expect(plan.start?.index).toBe(0);
  });

  it("runs again the step a changed step goes on from the conversation of", () => {
    const first = snapshotOf([
      script("research"),
      skill("draft", "new"),
      skill("polish", "reuse"),
    ]);
    const previous = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: "s1",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: first,
      at: LAUNCHED,
    });
    previous.scriptEnded({
      seq: 0,
      status: "success",
      outputs: {},
      nextSessionId: "s2",
      at: ENDED,
    });
    previous.advance({ fromSeq: 1, nextSessionId: "s3", at: ENDED });
    previous.advance({ fromSeq: 2, nextSessionId: null, at: ENDED });

    const plan = service.modified(previous, {
      next: snapshotOf([
        script("research"),
        skill("draft", "new"),
        { ...skill("polish", "reuse"), args: "shorter" } as SnapshotStep,
      ]),
    });

    expect(plan.rows).toEqual([
      { stepId: "research", kept: true, reason: "unchanged" },
      { stepId: "draft", kept: false, reason: "conversation" },
      { stepId: "polish", kept: false, reason: "changed" },
    ]);
    expect(plan.start?.index).toBe(1);
  });
});

describe("RunAgainDomainService, a workflow step", () => {
  const DEEP: SnapshotStep = {
    kind: "workflow",
    id: "deep",
    workflow: "ship-deep",
    script: {
      level: "project",
      root: "/code/platform",
      path: ".verdikt/flows/ship-deep.js",
      fingerprint: "f1",
      content: "export const meta = {};\n",
    },
    args: null,
    agent: null,
    model: "opus",
    effort: "high",
    transition: "goes-on",
    foreach: null,
    variantStep: null,
    outputs: [],
    route: null,
    notify: null,
  };

  it("never carries the earlier workflow run into a run again, so a Restart there starts the workflow afresh", () => {
    const first = snapshotOf([DEEP, script("ship")]);
    const previous = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: "s1",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: first,
      at: LAUNCHED,
    });
    previous.workflowRunStarted({ seq: 0, runId: "wf_r1", at: LAUNCHED });
    previous.scriptEnded({
      seq: 0,
      status: "success",
      outputs: { result: "done" },
      nextSessionId: null,
      at: ENDED,
    });
    const next = snapshotOf([DEEP, script("ship", { content: "exit 1\n" })]);
    const plan = service.modified(previous, { next: next });

    const again = FlowRunAggregate.startAgain({
      id: "run-2",
      taskId: "task-1",
      sessionId: null,
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: next,
      kept: plan.start?.kept ?? [],
      keptResults: null,
      index: plan.start?.index ?? 0,
      labels: [],
      at: ENDED,
    });

    expect(plan.start?.kept.map(({ seq }) => seq)).toEqual([0]);
    expect(again.stepAt(0)).toMatchObject({
      workflowRunId: null,
      sessionId: null,
    });
    expect(
      new WorkflowStepDomainService(
        new StepAgentDomainService(),
        new FrozenStepDomainService(),
      ).resumeOf(again.steps, "deep"),
    ).toBeNull();
  });
});

describe("RunAgainDomainService, another A/B", () => {
  const FIRST = snapshotOf([script("research"), PLAN, PICK], '["A","B"]');

  it("offers the foreach step that reads a flow input, its variants and the steps it may start from", () => {
    expect(service.abOf(ranThrough(FIRST))).toEqual({
      stepId: "plan",
      input: "variants",
      starts: ["research", "plan"],
      variants: [
        { value: "A", label: "A", ran: true },
        { value: "B", label: "B", ran: true },
      ],
    });
  });

  it("offers no result to keep once the foreach step changed", () => {
    const next = snapshotOf([
      script("research"),
      { ...PLAN, timeoutMs: 1 } as SnapshotStep,
      PICK,
    ]);

    expect(service.abWith(ranThrough(FIRST), { next: next })).toMatchObject({
      starts: ["research", "plan"],
      variants: [
        { value: "A", ran: false },
        { value: "B", ran: false },
      ],
    });
  });

  it("offers no start that would keep a step that changed", () => {
    const next = snapshotOf([
      script("research", { content: "exit 1\n" }),
      PLAN,
      PICK,
    ]);

    expect(service.abWith(ranThrough(FIRST), { next: next })).toMatchObject({
      starts: ["research"],
      variants: [
        { value: "A", ran: true },
        { value: "B", ran: true },
      ],
    });
  });

  it("offers nothing once the flow has none of the steps it could start from", () => {
    expect(
      service.abWith(ranThrough(FIRST), {
        next: snapshotOf([script("other")]),
      }),
    ).toBeNull();
  });

  it("offers nothing for a flow with no foreach step that reads a flow input", () => {
    expect(
      service.abOf(ranThrough(snapshotOf([script("research")]))),
    ).toBeNull();
  });

  it("runs the checked variants, and keeps the result of an unchecked variant that ran", () => {
    const previous = ranThrough(FIRST);
    const plan = service.ab(previous, {
      next: FIRST,
      from: "plan",
      variants: [
        { value: "A", checked: false },
        { value: "B", checked: false },
        { value: "C", checked: true },
        { value: "D", checked: false },
      ],
    });

    expect(listOf(plan.snapshot)).toEqual('["A","B","C"]');
    expect(plan.start.index).toBe(1);
    expect(plan.start.kept.map(({ seq }) => seq)).toEqual([0]);
    expect(plan.start.keptResults).toEqual({
      stepId: "plan",
      items: [
        {
          index: 0,
          value: "A",
          from: "run-1/2",
          outputs: { done: "plan-2" },
          startedAt: ENDED,
          endedAt: ENDED,
        },
        {
          index: 1,
          value: "B",
          from: "run-1/3",
          outputs: { done: "plan-3" },
          startedAt: ENDED,
          endedAt: ENDED,
        },
      ],
    });
  });

  it("keeps the result of a variant played again with the time of its last start", () => {
    const previous = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: null,
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: FIRST,
      at: LAUNCHED,
    });
    const lastStart = new Date("2026-12-01T11:00:00.000Z");
    const ends = (
      seq: number,
      { status, at = ENDED }: { status: "success" | "failed"; at?: Date },
    ) =>
      previous.scriptEnded({
        seq,
        status,
        outputs: {},
        nextSessionId: null,
        at,
      });
    ends(0, { status: "success" });
    ends(2, { status: "success" });
    ends(3, { status: "failed" });
    previous.rerun({ seq: 3, sessionId: null, at: lastStart });
    ends(3, { status: "success", at: new Date("2026-12-01T11:01:00.000Z") });

    const plan = service.ab(previous, {
      next: FIRST,
      from: "plan",
      variants: [
        { value: "B", checked: false },
        { value: "C", checked: true },
      ],
    });

    expect(plan.start.keptResults?.items).toEqual([
      expect.objectContaining({ from: "run-1/3", startedAt: lastStart }),
    ]);
  });

  it("keeps an unchecked variant that ran, even when a checked one has the same value", () => {
    const plan = service.ab(ranThrough(FIRST), {
      next: FIRST,
      from: "plan",
      variants: [
        { value: "A", checked: true },
        { value: "A", checked: false },
      ],
    });

    expect(listOf(plan.snapshot)).toEqual('["A","A"]');
    expect(
      plan.start.keptResults?.items.map(({ index, from }) => ({ index, from })),
    ).toEqual([{ index: 1, from: "run-1/2" }]);
  });

  it("keeps no result when the foreach step itself changed", () => {
    const plan = service.ab(ranThrough(FIRST), {
      next: snapshotOf([
        script("research"),
        { ...PLAN, timeoutMs: 1 } as SnapshotStep,
        PICK,
      ]),
      from: "plan",
      variants: [
        { value: "A", checked: false },
        { value: "C", checked: true },
      ],
    });

    expect(listOf(plan.snapshot)).toEqual('["C"]');
    expect(plan.start.keptResults).toBeNull();
  });

  it("refuses a run with no variant checked", () => {
    expect(() =>
      service.ab(ranThrough(FIRST), {
        next: FIRST,
        from: "plan",
        variants: [{ value: "A", checked: false }],
      }),
    ).toThrow("no variant is checked");
  });

  it("refuses to keep a step that changed since the earlier run", () => {
    expect(() =>
      service.ab(ranThrough(FIRST), {
        next: snapshotOf([
          script("research", { content: "exit 1\n" }),
          PLAN,
          PICK,
        ]),
        from: "plan",
        variants: [{ value: "C", checked: true }],
      }),
    ).toThrow("research changed since the earlier run");
  });

  it("runs again a step whose variant calls a skill that changed, and keeps no result of it", () => {
    const over = {
      ...skill("plan", "new"),
      foreach: PLAN.foreach,
    } as SnapshotStep;
    const withSkill = (digest: string): FlowSnapshot => ({
      ...snapshotOf(
        [over, script("ship")],
        '[{"skill":"terse"},{"skill":"careful"}]',
      ),
      skillVersions: [
        { skill: "plan", level: "project", digest: "p1" },
        { skill: "terse", level: "project", digest },
        { skill: "careful", level: "project", digest: "c1" },
        { skill: "unused", level: "project", digest },
      ],
    });
    const ran = FlowRunAggregate.start({
      id: "run-1",
      taskId: "task-1",
      parent: null,
      sessionId: "s0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: withSkill("t1"),
      at: LAUNCHED,
    });
    ran.advance({ fromSeq: 1, nextSessionId: "s1", at: ENDED });
    ran.advance({ fromSeq: 2, nextSessionId: null, at: ENDED });
    ran.scriptEnded({
      seq: 3,
      status: "success",
      outputs: {},
      nextSessionId: null,
      at: ENDED,
    });

    expect(ran.isOver()).toBe(true);
    expect(ran.steps.map(({ item }) => item?.value ?? null)).toContainEqual({
      skill: "terse",
    });
    expect(service.modified(ran, { next: withSkill("t1") }).rows).toEqual([
      { stepId: "plan", kept: true, reason: "unchanged" },
      { stepId: "ship", kept: true, reason: "unchanged" },
    ]);
    expect(service.modified(ran, { next: withSkill("t2") }).rows).toEqual([
      { stepId: "plan", kept: false, reason: "changed" },
      { stepId: "ship", kept: false, reason: "after" },
    ]);
  });

  it("runs again a flow: step whose sub-flow changed, and keeps, without running it again, one whose sub-flow only moved to another commit", () => {
    const ran = ranThrough(snapshotOf([subFlow("final"), script("ship")]));

    const changed = service.modified(ran, {
      next: snapshotOf([
        subFlow("final", { content: "exit 1\n" }),
        script("ship"),
      ]),
    });
    const moved = service.modified(ran, {
      next: snapshotOf([
        subFlow("final", { commit: "def5678" }),
        script("ship", { content: "exit 1\n" }),
      ]),
    });

    expect(changed.rows).toEqual([
      { stepId: "final", kept: false, reason: "changed" },
      { stepId: "ship", kept: false, reason: "after" },
    ]);
    expect(moved.rows.map(({ kept }) => kept)).toEqual([true, false]);
    expect(moved.start?.kept).toEqual([
      expect.objectContaining({
        seq: 0,
        stepId: "final",
        outputs: { done: "final-0" },
      }),
    ]);
  });
});
