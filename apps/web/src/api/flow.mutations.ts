import type {
  AnswerStepInput,
  CreateFlowFileInput,
  EnterOutputInput,
  DiscardFlowFilesInput,
  FlowIdInput,
  LeaveLaneOutInput,
  NextStepInput,
  PrepareFlowInput,
  RestartRunInput,
  FlowRunInput,
  RunAgainInput,
  RunInput,
  RunStepInput,
  SkipStepInput,
  SignInServerAgainInput,
  SignInServerInput,
  StartRunAgainInput,
  TrustFlowInput,
  TrustRunAgainInput,
  TrustStepInput,
  TrustStepTestInput,
} from "@repo/sdk";
import {
  type QueryClient,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { invalidateArchived } from "~/lib/archived-queries";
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

export function useSignInFlowServer() {
  return useMutation({
    mutationKey: orpc.mcpServer.signIn.mutationKey(),
    mutationFn: (input: SignInServerInput) => orpc.mcpServer.signIn.call(input),
  });
}

export function useFlowSignInSettled() {
  return useMutation({
    mutationKey: orpc.mcpServer.signInSettled.mutationKey(),
    mutationFn: (input: SignInServerInput) =>
      orpc.mcpServer.signInSettled.call(input),
  });
}

export function useTrustFlowScripts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.trust.mutationKey(),
    mutationFn: (input: TrustFlowInput) => orpc.flow.trust.call(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.flow.suggest.key() });
    },
  });
}

export function useTrustStepTest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.trustStepTest.mutationKey(),
    mutationFn: (input: TrustStepTestInput) =>
      orpc.flow.trustStepTest.call(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: orpc.flow.prepareStepTest.key(),
      });
    },
  });
}

export function usePrepareRunAgain() {
  return useMutation({
    mutationKey: orpc.flow.prepareAgain.mutationKey(),
    mutationFn: (input: RunAgainInput) => orpc.flow.prepareAgain.call(input),
  });
}

export function useTrustRunAgain() {
  return useMutation({
    mutationKey: orpc.flow.trustAgain.mutationKey(),
    mutationFn: (input: TrustRunAgainInput) => orpc.flow.trustAgain.call(input),
  });
}

export function usePrepareStep() {
  return useMutation({
    mutationKey: orpc.flow.prepareStep.mutationKey(),
    mutationFn: (input: FlowRunInput) => orpc.flow.prepareStep.call(input),
  });
}

export function useTrustStep() {
  return useMutation({
    mutationKey: orpc.flow.trustStep.mutationKey(),
    mutationFn: (input: TrustStepInput) => orpc.flow.trustStep.call(input),
  });
}

export function useSignInServerAgain() {
  return useMutation({
    mutationKey: orpc.mcpServer.signInAgain.mutationKey(),
    mutationFn: (input: SignInServerAgainInput) =>
      orpc.mcpServer.signInAgain.call(input),
  });
}

export function useSignInSettledAgain() {
  return useMutation({
    mutationKey: orpc.mcpServer.signInSettledAgain.mutationKey(),
    mutationFn: (input: SignInServerAgainInput) =>
      orpc.mcpServer.signInSettledAgain.call(input),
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

export function useSkipStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.skipStep.mutationKey(),
    mutationFn: (input: SkipStepInput) => orpc.flow.skipStep.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useContinueStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.continueStep.mutationKey(),
    mutationFn: (input: RunStepInput) => orpc.flow.continueStep.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useRestartRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.restartRun.mutationKey(),
    mutationFn: (input: RestartRunInput) => orpc.flow.restartRun.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useRunFlowAgain() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.runAgain.mutationKey(),
    mutationFn: (input: StartRunAgainInput) => orpc.flow.runAgain.call(input),
    onSuccess: async ({ target }) => {
      await queryClient.invalidateQueries({
        queryKey: orpc.flow.taskRuns.key(),
      });
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

async function rereadRuns(queryClient: QueryClient): Promise<void> {
  await Promise.all(
    [
      orpc.flow.run.key(),
      orpc.flow.runStep.key(),
      orpc.flow.taskRuns.key(),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export function usePauseRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.pauseRun.mutationKey(),
    mutationFn: (input: RunInput) => orpc.flow.pauseRun.call(input),
    onSuccess: () => rereadRuns(queryClient),
  });
}

function isOfRun(variables: unknown, runId: string): boolean {
  return (
    typeof variables === "object" &&
    variables !== null &&
    "runId" in variables &&
    variables.runId === runId
  );
}

export function useRunPausing(runId: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.flow.pauseRun.mutationKey(),
      predicate: ({ state }) => isOfRun(state.variables, runId),
    }) > 0
  );
}

export function useRunResuming(runId: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.flow.resumeRun.mutationKey(),
      predicate: ({ state }) => isOfRun(state.variables, runId),
    }) > 0
  );
}

export function useResumeRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.resumeRun.mutationKey(),
    mutationFn: (input: RunInput) => orpc.flow.resumeRun.call(input),
    onSuccess: async ({ target }) => {
      if (target?.kind === "session") {
        await queryClient.invalidateQueries({
          queryKey: taskListQuery().queryKey,
        });
      }
    },
  });
}

export function useLeaveLaneOut() {
  return useMutation({
    mutationKey: orpc.flow.leaveLaneOut.mutationKey(),
    mutationFn: (input: LeaveLaneOutInput) =>
      orpc.flow.leaveLaneOut.call(input),
  });
}

export function useStopRun() {
  return useMutation({
    mutationKey: orpc.flow.stopRun.mutationKey(),
    mutationFn: (input: RunInput) => orpc.flow.stopRun.call(input),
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

export function useDiscardLocal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.discardLocal.mutationKey(),
    mutationFn: (input: DiscardFlowFilesInput) =>
      orpc.flow.discardLocal.call(input),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.flow.key() });
    },
  });
}

export function useCreateFlowFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.createFile.mutationKey(),
    mutationFn: (input: CreateFlowFileInput) =>
      orpc.flow.createFile.call(input),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.flow.key() });
    },
  });
}

export function useDeleteFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.flow.delete.mutationKey(),
    mutationFn: (input: DiscardFlowFilesInput) => orpc.flow.delete.call(input),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.flow.key() }),
        queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
        invalidateArchived(queryClient),
      ]);
    },
  });
}
