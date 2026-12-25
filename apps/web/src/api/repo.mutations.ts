import type { Repo, RepoBranch, RepoList, StartBranch } from "@repo/sdk";
import type { DisconnectRepoInput, OpenAgentFileInput } from "@repo/sdk/repo";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { repoListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type StartBranchChoice = { repoId: string; branch: RepoBranch };

function withStartBranch(
  list: RepoList,
  { repoId, startBranch }: { repoId: string } & Pick<Repo, "startBranch">,
): RepoList {
  return {
    repos: list.repos.map((repo) =>
      repo.id === repoId ? { ...repo, startBranch } : repo,
    ),
  };
}

function startBranchOf({
  isDefault,
  ref,
  name,
}: RepoBranch): StartBranch | null {
  return isDefault ? null : { ref, name };
}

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

export function useChooseStartBranch() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: repoListQuery().queryKey,
      mutationKey: orpc.repo.startFrom.mutationKey(),
      serializedBy: ({ repoId }: StartBranchChoice) => repoId,
      call: ({ repoId, branch }: StartBranchChoice) =>
        orpc.repo.startFrom.call({ repoId, ref: branch.ref }),
      apply: (list: RepoList, { repoId, branch }) =>
        withStartBranch(list, { repoId, startBranch: startBranchOf(branch) }),
      revert: (list, { input: { repoId, branch }, before }) => {
        const shown = list.repos.find(({ id }) => id === repoId);
        const kept = before.repos.find(({ id }) => id === repoId);
        return shown === undefined ||
          kept === undefined ||
          shown.startBranch?.ref !== startBranchOf(branch)?.ref
          ? list
          : withStartBranch(list, { repoId, startBranch: kept.startBranch });
      },
    }),
  );
}

export function useOpenAgentFile() {
  return useMutation({
    mutationKey: orpc.repo.openAgentFile.mutationKey(),
    mutationFn: (input: OpenAgentFileInput) =>
      orpc.repo.openAgentFile.call(input),
  });
}
