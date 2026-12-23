import type { FlowDetail, FlowStep } from "@repo/sdk";

export const LAUNCH_TEXT_LABEL = "What should it work on?";

export type LaunchAsk = "inputs" | "text" | "nothing";

export function textStepsOf({ steps }: Pick<FlowDetail, "steps">): FlowStep[] {
  return steps.filter((step) => step.takesLaunchText);
}

export function launchAskOf(
  flow: Pick<FlowDetail, "inputs" | "steps">,
): LaunchAsk {
  if (flow.inputs.length > 0) {
    return "inputs";
  }
  return textStepsOf(flow).length > 0 ? "text" : "nothing";
}

export function launchesFromList(
  flow: Pick<FlowDetail, "inputs" | "steps" | "level">,
): boolean {
  return flow.level === "project" && launchAskOf(flow) === "nothing";
}
