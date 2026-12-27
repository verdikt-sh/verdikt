import { useRepos } from "~/api/repo.queries";
import { useToolGroups } from "~/api/tool.queries";
import { repoOfFlow } from "~/lib/chosen-repo";
import { type ListedTool, toolsSeenFrom } from "~/lib/tool-ref";

export function useToolsOfFlow(flowId: string): readonly ListedTool[] {
  const { groups } = useToolGroups();
  const home = repoOfFlow(useRepos().data?.repos ?? [], flowId);
  return groups === null ? [] : toolsSeenFrom(groups, home?.id ?? null);
}
