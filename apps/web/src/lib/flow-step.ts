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
