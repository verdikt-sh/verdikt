import type { DisconnectRepoInput, OpenAgentFileInput } from "@repo/sdk/repo";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { repoListQuery } from "~/lib/host-queries";

async function invalidateRepos(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: repoListQuery().queryKey }),
    queryClient.invalidateQueries({ queryKey: orpc.flow.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.team.pickUpRepo.key() }),
  ]);
}

export function useAddRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.repo.add.mutationKey(),
    mutationFn: () => orpc.repo.add.call(),
    onSuccess: (repo) =>
      repo === null ? undefined : invalidateRepos(queryClient),
  });
}

export function useDisconnectRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.repo.disconnect.mutationKey(),
    mutationFn: (input: DisconnectRepoInput) =>
      orpc.repo.disconnect.call(input),
    onSettled: () => invalidateRepos(queryClient),
  });
}

export function useOpenAgentFile() {
  return useMutation({
    mutationKey: orpc.repo.openAgentFile.mutationKey(),
    mutationFn: (input: OpenAgentFileInput) =>
      orpc.repo.openAgentFile.call(input),
  });
}
