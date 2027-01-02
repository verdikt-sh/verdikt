import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  FlowSnapshot,
  SnapshotChooseStep,
  SnapshotScriptStep,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { SnapshotMergeStep } from "@repo/core/modules/flow/domain/flow/merge.types";
import type {
  StepWorkspace,
  VariantStep,
} from "@repo/core/modules/flow/domain/flow/variant.types";

export const FORK_OUTPUT = "url";

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");

export interface ForkRow {
  seq: number;
  step: string;
  parent: number | null;
  item: number | null;
  status: string;
  ended: boolean;
  session: boolean;
  recorded: boolean;
  explained: boolean;
  budget: boolean;
  round: number;
}

export function forkScript(id: string): SnapshotScriptStep {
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

export function forkSkill(id: string): SnapshotSkillStep {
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
    tools: [],
    agent: null,
  };
}

function variantStepIn(workspace: StepWorkspace): VariantStep {
  return { keep: "artifacts", state: [], budget: null, workspace };
}

export function forkStep(
  step: SnapshotScriptStep | SnapshotSkillStep,
  {
    labels,
    workspace,
    needs,
  }: { labels: readonly string[]; workspace: StepWorkspace; needs: boolean },
): SnapshotStep {
  return {
    ...step,
    foreach: labels.join("\n"),
    variantStep: variantStepIn(workspace),
    outputs: needs
      ? [
          {
            key: FORK_OUTPUT,
            type: "text",
            required: true,
            secret: false,
            show: false,
            refresh: null,
          },
        ]
      : null,
  };
}

export function forkChoose(variants: string): SnapshotChooseStep {
  return {
    kind: "choose",
    id: "pick",
    variants,
    question: null,
    judge: null,
    decides: false,
    transition: "goes-on",
    foreach: null,
    outputs: null,
    route: null,
    notify: null,
  };
}

export function forkMerge(joins: string, always: boolean): SnapshotMergeStep {
  return {
    kind: "merge",
    id: "merge",
    joins,
    resolve: { agent: null, model: "sonnet", effort: "medium", always },
    transition: "goes-on",
    foreach: null,
    outputs: null,
    route: null,
    notify: null,
  };
}

export function launchedFork(
  steps: SnapshotStep[],
  sessionId: string | null,
): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "fork",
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
  return FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "fork" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
}

function isAwaited(run: FlowRunAggregate, step: StepRunEntity): boolean {
  if (step.status !== "running" || step.endedAt !== null) return false;
  if (step.items !== null) return false;
  const kind = run.path().snapshotStep(step.seq)?.kind;
  const playsInSession =
    kind === "skill" || kind === "workflow" || step.resolveTarget() !== null;
  return (
    kind === "script" ||
    kind === "flow" ||
    (playsInSession && step.sessionId !== null)
  );
}

export function runsForNothing(run: FlowRunAggregate): boolean {
  return (
    run.status === "running" &&
    run.variantRequest() === null &&
    !run.steps.some((step) => isAwaited(run, step))
  );
}

export function forkRowsOf(run: FlowRunAggregate): ForkRow[] {
  return run.steps.map((step) => ({
    seq: step.seq,
    step: step.stepId,
    parent: step.parentSeq,
    item: step.item?.index ?? null,
    status: step.status,
    ended: step.endedAt !== null,
    session: step.sessionId !== null,
    recorded: step.item !== null && Object.hasOwn(step.outputs, FORK_OUTPUT),
    explained: step.failure !== null,
    budget: step.budgetReachedAt !== null,
    round: step.round,
  }));
}
