import type { OpenAgentFileInput } from "@repo/sdk/repo";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { repoListQuery } from "~/lib/host-queries";

export function useAddRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.repo.add.mutationKey(),
    mutationFn: () => orpc.repo.add.call(),
    onSuccess: (repo) =>
      repo === null
        ? undefined
        : Promise.all([
            queryClient.invalidateQueries({
              queryKey: repoListQuery().queryKey,
            }),
            queryClient.invalidateQueries({
              queryKey: orpc.team.pickUpRepo.key(),
            }),
          ]),
  });
}

export function useOpenAgentFile() {
  return useMutation({
    mutationKey: orpc.repo.openAgentFile.mutationKey(),
    mutationFn: (input: OpenAgentFileInput) =>
      orpc.repo.openAgentFile.call(input),
  });
}
