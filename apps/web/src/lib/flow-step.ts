import type { FlowRunStep, FlowStep } from "@repo/sdk";

export const STEP_KINDS = {
  skill: "Session",
  script: "Script",
  ask: "Question",
  choose: "Choice",
  merge: "Merge",
  unknown: "Unknown",
} as const satisfies Record<FlowStep["kind"], string>;

export function stepTitleOf(step: Pick<FlowStep, "kind" | "skill">): string {
  return step.kind === "skill" ? `/${step.skill}` : step.skill;
}

export function runStepTitleOf(step: FlowRunStep): string {
  return step.kind === "skill" ? `/${step.skill}` : step.id;
}
