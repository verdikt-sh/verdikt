import { useSearch } from "@tanstack/react-router";

import { useChosenRepo } from "~/hooks/use-chosen-repo";

export function useTaskRepo(flowId = ""): ReturnType<typeof useChosenRepo> {
  const { repo } = useSearch({ from: "/_app/new-task" });
  return useChosenRepo(flowId, repo);
}
