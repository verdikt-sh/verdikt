import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { putBackQuery } from "~/lib/host-queries";

export function useWasPutBack(taskId: string): boolean {
  return useQuery(putBackQuery(taskId)).data?.putBack ?? false;
}

export function usePutBackSeen() {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.checkpoint.putBackSeen.mutationOptions({
      onMutate: ({ taskId }) => {
        queryClient.setQueryData(putBackQuery(taskId).queryKey, {
          putBack: false,
        });
      },
      onError: (_error, { taskId }) =>
        queryClient.invalidateQueries({
          queryKey: putBackQuery(taskId).queryKey,
        }),
    }),
  );
}
