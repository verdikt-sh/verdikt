import type { AutomationErrors, FlowSummary } from "@repo/sdk";

export function flowFaultOf({
  onCheckout,
  problem,
}: Pick<FlowSummary, "onCheckout" | "problem">): AutomationErrors["flow"] {
  if (onCheckout) {
    return "on-checkout";
  }
  return problem === null ? null : "broken";
}
