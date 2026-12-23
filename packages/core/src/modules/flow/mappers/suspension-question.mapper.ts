import type { SuspensionView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";

export function suspensionQuestionOf(suspension: SuspensionView): string {
  if (suspension.kind === "approval") {
    return suspension.payload;
  }
  return suspension.kind === "ask"
    ? suspension.question
    : (suspension.question ??
        suspension.variants.map(({ label }) => label).join(", "));
}
