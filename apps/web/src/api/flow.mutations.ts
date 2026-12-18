import type {
  FlowIdInput,
  NextStepInput,
  PrepareFlowInput,
  TrustFlowInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { flowRunQuery, taskListQuery } from "~/lib/host-queries";

export function useNextStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.next.mutationKey(),
    mutationFn: (input: NextStepInput) => orpc.flow.next.call(input),
    onSuccess: async (run, { sessionId }) => {
      if (run.next !== null) {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
      queryClient.setQueryData(flowRunQuery(sessionId).queryKey, run);
    },
  });
}

export function useOpenFlow() {
  return useMutation({
    mutationKey: orpc.flow.open.mutationKey(),
    mutationFn: (input: FlowIdInput) => orpc.flow.open.call(input),
  });
}

export function usePrepareFlow() {
  return useMutation({
    mutationKey: orpc.flow.prepare.mutationKey(),
    mutationFn: (input: PrepareFlowInput) => orpc.flow.prepare.call(input),
  });
}

export function useTrustFlowScripts() {
  return useMutation({
    mutationKey: orpc.flow.trust.mutationKey(),
    mutationFn: (input: TrustFlowInput) => orpc.flow.trust.call(input),
  });
}
