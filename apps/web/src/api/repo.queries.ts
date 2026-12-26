import { useQuery } from "@tanstack/react-query";

import {
  agentFilesQuery,
  branchListQuery,
  repoListQuery,
} from "~/lib/host-queries";

export function useRepos() {
  return useQuery(repoListQuery());
}

export function useBranches(repoId: string | null) {
  return useQuery(branchListQuery(repoId));
}

export function useLoadedBranches(repoId: string | null) {
  return useQuery({ ...branchListQuery(repoId), enabled: false });
}

export function useAgentFiles(repoId: string) {
  return useQuery(agentFilesQuery(repoId));
}
