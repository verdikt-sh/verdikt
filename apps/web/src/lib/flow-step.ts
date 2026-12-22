import type { FlowRunStep, FlowStep } from "@repo/sdk";

import { flowStepLabel } from "~/lib/flow-entries";

export const STEP_KINDS = {
  skill: "Session",
  script: "Script",
  ask: "Question",
  choose: "Choice",
  merge: "Merge",
  flow: "Sub-flow",
  unknown: "Unknown",
} as const satisfies Record<FlowStep["kind"], string>;

export function stepTitleOf(step: Pick<FlowStep, "kind" | "skill">): string {
  return step.kind === "skill" ? `/${step.skill}` : step.skill;
}

export function runStepTitleOf(step: FlowRunStep): string {
  if (step.kind === "skill") return `/${step.skill}`;
  return step.kind === "flow" ? flowStepLabel(step.id, step.flow) : step.id;
}
