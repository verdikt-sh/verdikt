import type {
  InsightsStorageLimitsInput,
  InsightsStoragePolicyInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function usePreviewStoragePolicy() {
  return useMutation({
    mutationKey: orpc.insights.previewStoragePolicy.mutationKey(),
    mutationFn: (input: InsightsStorageLimitsInput) =>
      orpc.insights.previewStoragePolicy.call(input),
  });
}

export function useSetStoragePolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.insights.setStoragePolicy.mutationKey(),
    mutationFn: (input: InsightsStoragePolicyInput) =>
      orpc.insights.setStoragePolicy.call(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: orpc.insights.storage.key(),
        }),
        queryClient.invalidateQueries({
          queryKey: orpc.insights.overview.key(),
        }),
      ]),
  });
}
