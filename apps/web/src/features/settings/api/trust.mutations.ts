import type { TrustedRepo, TrustedRepos } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { trustedReposQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

function inNameOrder(repos: TrustedRepo[]): TrustedRepo[] {
  return repos.toSorted((one, other) => {
    if (one.name === other.name) return 0;
    return one.name < other.name ? -1 : 1;
  });
}

export function useRevokeTrust(onFailed: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: trustedReposQuery().queryKey,
    mutationKey: orpc.script.revoke.mutationKey(),
    call: (repoId: string | null) => orpc.script.revoke.call({ repoId }),
    apply: (trusted: TrustedRepos, repoId) => ({
      ...trusted,
      repos: trusted.repos.filter((repo) => repo.repoId !== repoId),
      personalFlows: repoId === null ? [] : trusted.personalFlows,
      personalTools: repoId === null ? [] : trusted.personalTools,
      personalMcpServers: repoId === null ? [] : trusted.personalMcpServers,
    }),
    revert: (trusted, { input, before }) => ({
      ...trusted,
      repos: inNameOrder([
        ...trusted.repos.filter(({ repoId }) => repoId !== input),
        ...before.repos.filter(({ repoId }) => repoId === input),
      ]),
      personalFlows:
        input === null ? before.personalFlows : trusted.personalFlows,
      personalTools:
        input === null ? before.personalTools : trusted.personalTools,
      personalMcpServers:
        input === null ? before.personalMcpServers : trusted.personalMcpServers,
    }),
  });
  return useMutation({
    ...write,
    onError: onFailed,
    onSettled: () => {
      write.onSettled();
      return queryClient.invalidateQueries({
        queryKey: orpc.script.get.key(),
      });
    },
  });
}
