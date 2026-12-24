import type { FlowSummary } from "@repo/sdk";

import { matching } from "~/lib/name-matching";

export type FlowsFrom = "repository" | "personal" | "organisation";

const LEVELS = {
  repository: "project",
  personal: "personal",
  organisation: "organisation",
} as const satisfies Record<FlowsFrom, FlowSummary["level"]>;

export function flowsFromOf(flowId: string): FlowsFrom | null {
  const [level] = flowId.split(":");
  if (level === "project") {
    return "repository";
  }
  return level === "personal" || level === "organisation" ? level : null;
}

export function offeredFrom<
  Flow extends Pick<FlowSummary, "level" | "launchable">,
>(flows: readonly Flow[], from: FlowsFrom): Flow[] {
  return flows.filter((flow) => flow.level === LEVELS[from] && flow.launchable);
}

export function filteredFlows<
  Flow extends Pick<FlowSummary, "name" | "description">,
>(flows: readonly Flow[], typed: string): Flow[] {
  const wanted = typed.trim().toLowerCase();
  const named = matching(flows, wanted.replace(/^\//u, ""));
  const described = flows.filter(
    (flow) =>
      !named.includes(flow) &&
      flow.description?.toLowerCase().includes(wanted) === true,
  );
  return [...named, ...described];
}
