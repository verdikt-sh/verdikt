import { useSearch } from "@tanstack/react-router";

import { useStartLike } from "~/features/new-task/hooks/use-start-like";
import { useChosenRepo } from "~/hooks/use-chosen-repo";

export function useTaskRepo(flowId = ""): ReturnType<typeof useChosenRepo> {
  const { repo } = useSearch({ from: "/_app/new-task" });
  return useChosenRepo(flowId, { named: repo, like: useStartLike(flowId) });
}
