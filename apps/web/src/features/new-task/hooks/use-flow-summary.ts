import type { FlowSummary } from "@repo/sdk";

import { useFlowGroups } from "~/api/flow.queries";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";

export function useFlowSummary(id: string): FlowSummary | null {
  const { flows } = useTaskRepo(id);
  const { groups } = useFlowGroups();
  const isAsked = (flow: FlowSummary): boolean => flow.id === id;
  return (
    flows.flows.find(isAsked) ??
    groups?.flatMap((group) => group.flows).find(isAsked) ??
    null
  );
}
