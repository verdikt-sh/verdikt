import { useQuery } from "@tanstack/react-query";

import { agentFilesQuery, repoListQuery } from "~/lib/host-queries";

export function useRepos() {
  return useQuery(repoListQuery());
}

export function useAgentFiles(repoId: string) {
  return useQuery(agentFilesQuery(repoId));
}
