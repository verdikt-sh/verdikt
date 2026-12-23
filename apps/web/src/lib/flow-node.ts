import type { StepEdge, StepWithRuns } from "@repo/sdk";

import { skillStepName } from "~/lib/flow-step";
import { formatCounted, type Noun } from "~/lib/format";

export const STEP: Noun = { one: "step", other: "steps" };

export function nodeTitle(
  step: Pick<StepWithRuns, "id" | "does" | "session">,
): string {
  return step.session === null
    ? step.does
    : skillStepName({ id: step.id, skill: step.does });
}

function edgeText(edge: StepEdge, first: boolean): string {
  const lead = first ? "Goes to" : "to";
  const to = edge.to ?? "the end";
  const answer = edge.answer === null ? "" : ` on ${edge.answer}`;
  return `${lead} ${to}${answer}${edge.taken ? " (taken)" : ""}`;
}

export function nextText(next: readonly StepEdge[]): string {
  return next.map((edge, at) => edgeText(edge, at === 0)).join(", ");
}

export function stepCountOf(count: number): string {
  return formatCounted(count, STEP);
}
