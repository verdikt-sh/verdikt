import type { TaskMergeInput } from "@repo/sdk/variant";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { leftConflictQuery } from "~/lib/host-queries";

export function usePutBackMerge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.variant.putBackMerge.mutationKey(),
    mutationFn: (input: TaskMergeInput) =>
      orpc.variant.putBackMerge.call(input),
    onSettled: (_answer, _error, { taskId }) =>
      queryClient.invalidateQueries({
        queryKey: leftConflictQuery(taskId).queryKey,
      }),
  });
}
