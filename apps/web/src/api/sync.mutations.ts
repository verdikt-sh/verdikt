import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import {
  invalidateServerState,
  preferencesQuery,
  taskListQuery,
} from "~/lib/host-queries";

export function useDisconnect() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.sync.disconnect.mutationKey(),
    mutationFn: (orgId: string) => orpc.sync.disconnect.call({ orgId }),
    onSettled: () =>
      Promise.all([
        invalidateServerState(queryClient),
        queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
        queryClient.invalidateQueries({
          queryKey: preferencesQuery().queryKey,
        }),
      ]),
  });
}

export function useLeaving(): ReadonlySet<string> {
  const leaving = useMutationState({
    filters: {
      mutationKey: orpc.sync.disconnect.mutationKey(),
      status: "pending",
    },
    select: (mutation) => mutation.state.variables,
  });
  return new Set(
    leaving.filter((orgId): orgId is string => typeof orgId === "string"),
  );
}

export function useWakeSync() {
  return useMutation({
    mutationKey: orpc.sync.wake.mutationKey(),
    mutationFn: () => orpc.sync.wake.call({ orgId: null }),
  });
}
