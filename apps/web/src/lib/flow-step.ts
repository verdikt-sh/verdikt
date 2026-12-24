import type { FlowRunStep, FlowStep } from "@repo/sdk";

import { flowStepLabel } from "~/lib/flow-entries";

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

export function flowStepNameOf(
  step: Pick<FlowStep, "id" | "kind" | "skill">,
): string {
  return step.kind === "script" ? step.id : stepTitleOf(step);
}

export function runStepTitleOf(step: FlowRunStep): string {
  if (step.kind === "skill") return `/${step.skill}`;
  if (step.kind === "workflow") return `workflow ${step.workflow}`;
  return step.kind === "flow" ? flowStepLabel(step.id, step.flow) : step.id;
}

export function runsInSession<Step extends { kind: string }>(
  step: Step,
): step is Extract<Step, { kind: "skill" | "workflow" }> {
  return step.kind === "skill" || step.kind === "workflow";
}
