import type {
  AnswerBurstInput,
  AutomationInput,
  OccurrenceInput,
} from "@repo/sdk";
import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import {
  rereadAutomation,
  rereadRuns,
  withoutQueued,
} from "~/lib/automation-cache";
import { automationQuery } from "~/lib/automation-queries";
import { orpc } from "~/lib/host";

function idOf(variables: unknown): string | null {
  return typeof variables === "object" &&
    variables !== null &&
    "id" in variables &&
    typeof variables.id === "string"
    ? variables.id
    : null;
}

export function useLookNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.look.mutationKey(),
    mutationFn: (input: AutomationInput) => orpc.automation.look.call(input),
    onSuccess: (_found, { id }) => rereadAutomation(queryClient, id),
  });
}

export function useIsLooking(id: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.automation.look.mutationKey(),
      predicate: ({ state: { variables } }) => idOf(variables) === id,
    }) > 0
  );
}

export function useResumeTrigger() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.resume.mutationKey(),
    mutationFn: (input: AutomationInput) => orpc.automation.resume.call(input),
    onSuccess: (_found, { id }) => rereadAutomation(queryClient, id),
  });
}

export function useAnswerBurst() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.answerBurst.mutationKey(),
    mutationFn: (input: AnswerBurstInput) =>
      orpc.automation.answerBurst.call(input),
    onSuccess: async (_found, { id }) => {
      void rereadRuns(queryClient, id);
      await rereadAutomation(queryClient, id);
    },
  });
}

export function useSkipQueued(automationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.skip.mutationKey(),
    mutationFn: (input: OccurrenceInput) => orpc.automation.skip.call(input),
    onSuccess: (_found, { id }) => {
      queryClient.setQueryData(
        automationQuery(automationId).queryKey,
        (found) =>
          found?.automation
            ? { automation: withoutQueued(found.automation, new Set([id])) }
            : found,
      );
      void rereadAutomation(queryClient, automationId);
      void rereadRuns(queryClient, automationId);
    },
  });
}

export function useRunsBeingSkipped(): ReadonlySet<string> {
  const ids = useMutationState({
    filters: {
      mutationKey: orpc.automation.skip.mutationKey(),
      status: "pending",
    },
    select: ({ state: { variables } }) => idOf(variables),
  });
  return new Set(ids.filter((id) => id !== null));
}
