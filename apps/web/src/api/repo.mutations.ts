import type { FlowSummary, Repo, RepoBranch, RepoList } from "@repo/sdk";
import type { DisconnectRepoInput } from "@repo/sdk/repo";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef } from "react";

import { orpc } from "~/lib/host";
import { repoListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { startRefOf } from "~/lib/start-ask";
import { startBranchOf } from "~/lib/start-branches";

const FETCHED_AHEAD_AGAIN_AFTER_MS = 5000;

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

export function useFetchAhead(
  repo: Repo | null,
  flow: Pick<FlowSummary, "onCheckout"> | null,
): () => void {
  const asked = useRef<{ start: string; at: number } | null>(null);
  const repoId = flow?.onCheckout === true ? null : (repo?.id ?? null);
  const startRef = startRefOf(repo);

  const ask = (start: string): void => {
    const now = Date.now();
    const last = asked.current;
    if (
      repoId === null ||
      (last?.start === start &&
        Math.abs(now - last.at) < FETCHED_AHEAD_AGAIN_AFTER_MS)
    ) {
      return;
    }
    asked.current = { start, at: now };
    orpc.repo.fetchAhead.call({ repoId, startRef }).catch(() => undefined);
  };

  const start = `${repoId ?? ""} ${startRef ?? ""}`;
  const moved = useEffectEvent((to: string) => {
    if (asked.current !== null) {
      ask(to);
    }
  });
  useEffect(() => {
    moved(start);
  }, [start]);

  return () => {
    ask(start);
  };
}
