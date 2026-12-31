import type {
  AnswerBurstInput,
  AutomationInput,
  AutomationList,
  FoundAutomation,
  OccurrenceInput,
  OccurrencePage,
} from "@repo/sdk";
import {
  type InfiniteData,
  type QueryClient,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { rereadRuns, withRunSkipped, withSaved } from "~/lib/automation-cache";
import { automationQuery, automationRunsQuery } from "~/lib/automation-queries";
import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";

async function keepFound(
  queryClient: QueryClient,
  { found, id }: { found: FoundAutomation; id: string },
): Promise<void> {
  const { queryKey } = automationQuery(id);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, { automation: found.automation });
  const saved = found.automation?.automation;
  if (saved !== undefined) {
    queryClient.setQueriesData<AutomationList>(
      { queryKey: orpc.automation.list.key() },
      (list) => (list === undefined ? list : withSaved(list, saved)),
    );
  }
}

function isAbout(variables: unknown, id: string): boolean {
  return (
    typeof variables === "object" &&
    variables !== null &&
    "id" in variables &&
    variables.id === id
  );
}

export function useLookNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.look.mutationKey(),
    mutationFn: (input: AutomationInput) => orpc.automation.look.call(input),
    onSuccess: (found, { id }) => keepFound(queryClient, { found, id }),
  });
}

export function useIsLooking(id: string): boolean {
  return (
    useIsMutating({
      mutationKey: orpc.automation.look.mutationKey(),
      predicate: ({ state: { variables } }) => isAbout(variables, id),
    }) > 0
  );
}

export function useResumeTrigger() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.resume.mutationKey(),
    mutationFn: (input: AutomationInput) => orpc.automation.resume.call(input),
    onSuccess: (found, { id }) => keepFound(queryClient, { found, id }),
  });
}

export function useAnswerBurst() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.answerBurst.mutationKey(),
    mutationFn: (input: AnswerBurstInput) =>
      orpc.automation.answerBurst.call(input),
    onSuccess: async (found, { id }) => {
      await keepFound(queryClient, { found, id });
      void rereadRuns(queryClient, id);
    },
  });
}

export function useSkipQueued(automationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: automationRunsQuery(automationId).queryKey,
      mutationKey: orpc.automation.skip.mutationKey(),
      call: (input: OccurrenceInput) => orpc.automation.skip.call(input),
      apply: (runs: InfiniteData<OccurrencePage>, { id }) =>
        withRunSkipped(runs, { id, skipped: true }),
      revert: (runs, { input: { id } }) =>
        withRunSkipped(runs, { id, skipped: false }),
    }),
    onSettled: () => {
      void rereadRuns(queryClient, automationId);
    },
  });
}
