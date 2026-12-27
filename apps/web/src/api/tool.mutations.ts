import type {
  ShowToolFileInput,
  ToolDone,
  ToolFileInput,
  ToolGroups,
  ToolSummary,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { toolGroupsQuery } from "~/lib/tool-queries";

function withoutTool(
  groups: ToolGroups,
  { repoId, name }: ToolFileInput,
): ToolGroups {
  const others = (tools: readonly ToolSummary[]): ToolSummary[] =>
    tools.filter(
      (tool) => tool.name !== name || (tool.problem?.files.length ?? 0) > 1,
    );
  return repoId === null
    ? { ...groups, personal: others(groups.personal) }
    : {
        ...groups,
        groups: groups.groups.map((group) =>
          group.repoId === repoId
            ? { ...group, tools: others(group.tools) }
            : group,
        ),
      };
}

export function useShowToolFile() {
  return useMutation({
    mutationKey: orpc.tool.showFile.mutationKey(),
    mutationFn: (input: ShowToolFileInput) => orpc.tool.showFile.call(input),
  });
}

export function useRemoveTool() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation<ToolFileInput, ToolGroups, ToolDone>(queryClient, {
      queryKey: toolGroupsQuery().queryKey,
      mutationKey: orpc.tool.remove.mutationKey(),
      call: (input) => orpc.tool.remove.call(input),
      apply: withoutTool,
      revert: (_groups, { before }) => before,
    }),
  );
}
