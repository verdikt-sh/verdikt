import type { FlowSummary } from "@repo/sdk";

export const LAUNCH_TEXT_LABEL = "What should it work on?";

export function launchesFromList(
  flow: Pick<FlowSummary, "launchAsk" | "level">,
): boolean {
  return flow.level === "project" && flow.launchAsk === "nothing";
}
