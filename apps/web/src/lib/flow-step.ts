import type { FlowRunStep, FlowStep } from "@repo/sdk";

const DEFAULT_ID_END = /^(?:-\d+)?$/u;

export const MERGE_ALL_PARTS = "merge · all parts";

export const STEP_KINDS = {
  skill: "Session",
  script: "Script",
  ask: "Question",
  choose: "Choice",
  merge: "Merge",
  flow: "Sub-flow",
  workflow: "Workflow",
  unknown: "Unknown",
} as const satisfies Record<FlowStep["kind"], string>;

export const TRANSITIONS = {
  "goes-on": "Goes on by itself",
  waits: "Waits for you",
} as const satisfies Record<FlowStep["transition"], string>;

const REFERENCE = /\$\{\{\s*(?:inputs\.)?(.+?)\s*\}\}/gu;

const TYPED = "$ARGUMENTS";

type NamedStep = Pick<FlowStep, "id" | "kind" | "skill">;

export function stepTitleOf(step: Pick<FlowStep, "kind" | "skill">): string {
  return step.kind === "skill" ? `/${step.skill}` : step.skill;
}

export function flowStepLabel(step: string, flowName: string): string {
  return `${step} · /${flowName}`;
}

export function workflowStepName(workflow: string): string {
  return `workflow ${workflow}`;
}

export function skillStepName({
  id,
  skill,
  args = null,
}: {
  id: string;
  skill: string;
  args?: string | null;
}): string {
  const taken = id.startsWith(skill) ? id.slice(skill.length) : null;
  if (taken === null || !DEFAULT_ID_END.test(taken)) return id;
  return args === null ? `/${skill}` : `/${skill} ${args}`;
}

function isNamedById({ kind }: Pick<FlowStep, "kind">): boolean {
  return kind === "script" || kind === "workflow";
}

export function stepNameOf(step: NamedStep): string {
  return isNamedById(step) ? step.id : stepTitleOf(step);
}

export function stepSubjectOf(
  step: NamedStep & Pick<FlowStep, "args" | "description">,
): string | null {
  if (step.kind === "skill") {
    return step.args ?? step.description;
  }
  return isNamedById(step) ? step.skill : step.id;
}

export function runStepTitleOf(step: FlowRunStep): string {
  if (step.kind === "skill") {
    return skillStepName({ id: step.id, skill: step.skill });
  }
  if (step.kind === "workflow") return workflowStepName(step.workflow);
  if (step.kind === "merge") return MERGE_ALL_PARTS;
  return step.kind === "flow" ? flowStepLabel(step.id, step.flow) : step.id;
}

export function runsInSession<Step extends { kind: string }>(
  step: Step,
): step is Extract<Step, { kind: "skill" | "workflow" }> {
  return step.kind === "skill" || step.kind === "workflow";
}

export function withShownReferences(text: string): string {
  return text
    .replaceAll(REFERENCE, (_, name: string) => `‹${name}›`)
    .replaceAll(TYPED, "‹what you type›");
}

export function routesOf({ next }: Pick<FlowStep, "next">): string | null {
  const routes = next.flatMap(({ answer, to }) =>
    answer === null ? [] : [`${answer} → ${to ?? "the end"}`],
  );
  return routes.length === 0 ? null : routes.join(", ");
}
