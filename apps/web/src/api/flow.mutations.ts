import type { FlowEdit, NextStepInput } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { flowQuery, flowRunQuery } from "~/lib/host-queries";

export function useNextStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.next.mutationKey(),
    mutationFn: (input: NextStepInput) => orpc.flow.next.call(input),
    onSuccess: (run, { sessionId }) => {
      queryClient.setQueryData(flowRunQuery(sessionId).queryKey, run);
    },
  });
}

function rereadLists(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: orpc.flow.groups.key() });
  void queryClient.invalidateQueries({ queryKey: orpc.flow.list.key() });
}

export function useCreateFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.create.mutationKey(),
    mutationFn: () => orpc.flow.create.call(),
    onSuccess: () => {
      rereadLists(queryClient);
    },
  });
}

export function useEditFlow(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.edit.mutationKey(),
    mutationFn: (edit: FlowEdit) => orpc.flow.edit.call({ id, edit }),
    onSuccess: (flow) => {
      queryClient.setQueryData(flowQuery(flow.id).queryKey, flow);
      rereadLists(queryClient);
    },
  });
}
