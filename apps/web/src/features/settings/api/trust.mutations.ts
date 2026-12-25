import type { TrustedRepos } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { trustedReposQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

export function useRevokeTrust(onFailed: (error: unknown) => void) {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: trustedReposQuery().queryKey,
    mutationKey: orpc.script.revoke.mutationKey(),
    call: (repoId: string | null) => orpc.script.revoke.call({ repoId }),
    apply: (trusted: TrustedRepos, repoId) => ({
      ...trusted,
      repos: trusted.repos.filter((repo) => repo.repoId !== repoId),
      personalMcpServers: repoId === null ? [] : trusted.personalMcpServers,
    }),
    revert: (trusted, { input, before }) => {
      const shown = new Set(trusted.repos.map(({ repoId }) => repoId));
      return {
        ...trusted,
        repos: before.repos.filter(
          ({ repoId }) => repoId === input || shown.has(repoId),
        ),
        personalMcpServers:
          input === null
            ? before.personalMcpServers
            : trusted.personalMcpServers,
      };
    },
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
