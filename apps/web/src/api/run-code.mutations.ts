import type { WorkFromInput } from "@repo/sdk/checkpoint";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

export function useWorkFrom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.checkpoint.workFrom.mutationKey(),
    mutationFn: (input: WorkFromInput) => orpc.checkpoint.workFrom.call(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: orpc.checkpoint.runCodes.key(),
        }),
        queryClient.invalidateQueries({
          queryKey: orpc.checkpoint.runCodeCounts.key(),
        }),
        queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
      ]);
    },
  });
}
