import type { NewerRelease } from "@repo/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { newerReleaseQuery } from "~/lib/host-queries";

export function useNewerRelease(): NewerRelease {
  return useQuery(newerReleaseQuery()).data ?? null;
}

export function useCheckReleasesNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.release.checkNow.mutationKey(),
    mutationFn: () => orpc.release.checkNow.call(),
    onSuccess: (check) => {
      queryClient.setQueryData(newerReleaseQuery().queryKey, check.release);
    },
  });
}
