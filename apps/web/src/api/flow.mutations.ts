import type {
  AnswerStepInput,
  EnterOutputInput,
  FlowIdInput,
  NextStepInput,
  PrepareFlowInput,
  RunStepInput,
  TrustFlowInput,
  TrustSuggestInput,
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

export function useTrustSuggest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.trustSuggest.mutationKey(),
    mutationFn: (input: TrustSuggestInput) =>
      orpc.flow.trustSuggest.call(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: orpc.flow.suggest.key(),
      });
    },
  });
}

export function useEnterOutput() {
  return useMutation({
    mutationKey: orpc.flow.enterOutput.mutationKey(),
    mutationFn: (input: EnterOutputInput) => orpc.flow.enterOutput.call(input),
  });
}

export function useOneMoreRound() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.oneMoreRound.mutationKey(),
    mutationFn: (input: RunStepInput) => orpc.flow.oneMoreRound.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useRerunStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.rerunStep.mutationKey(),
    mutationFn: (input: RunStepInput) => orpc.flow.rerunStep.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useAnswerStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.answerStep.mutationKey(),
    mutationFn: (input: AnswerStepInput) => orpc.flow.answerStep.call(input),
    onSuccess: async ({ handled }) => {
      if (handled) {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useApproveStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.approveStep.mutationKey(),
    mutationFn: (input: RunStepInput) => orpc.flow.approveStep.call(input),
    onSuccess: async ({ target }) => {
      if (target !== null) {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useRejectStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.rejectStep.mutationKey(),
    mutationFn: (input: RunStepInput) => orpc.flow.rejectStep.call(input),
    onSuccess: async ({ handled }) => {
      if (handled) {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}
