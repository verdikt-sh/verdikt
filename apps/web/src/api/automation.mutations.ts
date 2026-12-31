import type {
  ApproveOccurrenceInput,
  AutomationInput,
  AutomationList,
  OccurrenceDetail,
  OccurrenceInput,
  TriggerTools,
  TrustToolInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import {
  type AutomationCreation,
  AutomationRefusedError,
  rereadAutomation,
  rereadRuns,
  withCreated,
  withRunStatus,
  withoutAutomation,
  withRestored,
  withSaved,
  withTurned,
  withTurnUndone,
} from "~/lib/automation-cache";
import {
  automationListQuery,
  automationQuery,
  automationRunQuery,
} from "~/lib/automation-queries";
import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { toolQuery, triggerToolsQuery } from "~/lib/tool-queries";

export function useCreateAutomation() {
  const queryClient = useQueryClient();
  const orgId = useShownSpace().current;
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: automationListQuery(orgId).queryKey,
      mutationKey: orpc.automation.create.mutationKey(),
      call: async ({ input }: AutomationCreation) => {
        const { errors } = await orpc.automation.create.call(input);
        if (errors !== null) {
          throw new AutomationRefusedError(errors);
        }
      },
      apply: withCreated,
      revert: (list, { input }) => withoutAutomation(list, input.id),
    }),
  );
}

export function useUpdateAutomation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.update.mutationKey(),
    mutationFn: async (
      input: Parameters<typeof orpc.automation.update.call>[0],
    ) => {
      const { automation, errors } = await orpc.automation.update.call(input);
      if (errors !== null) {
        throw new AutomationRefusedError(errors);
      }
      return automation;
    },
    onSuccess: (automation) => {
      if (automation === null) {
        return;
      }
      const saved = automation.automation;
      queryClient.setQueryData(automationQuery(saved.id).queryKey, {
        automation,
      });
      queryClient.setQueriesData<AutomationList>(
        { queryKey: orpc.automation.list.key() },
        (list) => (list === undefined ? list : withSaved(list, saved)),
      );
      void rereadAutomation(queryClient, saved.id);
    },
  });
}

export function useTurnAutomation() {
  const queryClient = useQueryClient();
  const orgId = useShownSpace().current;
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: automationListQuery(orgId).queryKey,
      mutationKey: orpc.automation.turn.mutationKey(),
      serializedBy: ({ id }) => id,
      call: (input: Parameters<typeof orpc.automation.turn.call>[0]) =>
        orpc.automation.turn.call(input),
      apply: withTurned,
      revert: withTurnUndone,
    }),
  );
}

export function useRemoveAutomation() {
  const queryClient = useQueryClient();
  const orgId = useShownSpace().current;
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: automationListQuery(orgId).queryKey,
      mutationKey: orpc.automation.remove.mutationKey(),
      call: (input: AutomationInput) => orpc.automation.remove.call(input),
      apply: (list: AutomationList, { id }) => withoutAutomation(list, id),
      revert: (list, { input: { id }, before }) =>
        withRestored(list, { id, before }),
    }),
  );
}

export function useRunAutomation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.runNow.mutationKey(),
    mutationFn: (input: AutomationInput) => orpc.automation.runNow.call(input),
    onSuccess: (_found, { id }) => {
      void queryClient.invalidateQueries({
        queryKey: orpc.automation.list.key(),
      });
      void rereadRuns(queryClient, id);
    },
  });
}

export function useApproveRun(id: string) {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: automationRunQuery(id).queryKey,
      mutationKey: orpc.automation.approve.mutationKey(),
      call: (input: ApproveOccurrenceInput) =>
        orpc.automation.approve.call(input),
      apply: (run: OccurrenceDetail) => withRunStatus(run, "starting"),
      revert: (_run, { before }) => before,
    }),
  );
}

export function useSkipRun(id: string) {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: automationRunQuery(id).queryKey,
      mutationKey: orpc.automation.skip.mutationKey(),
      call: (input: OccurrenceInput) => orpc.automation.skip.call(input),
      apply: (run: OccurrenceDetail) => withRunStatus(run, "skipped"),
      revert: (_run, { before }) => before,
    }),
  );
}

export function useTrustTriggerTool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.automation.trustTool.mutationKey(),
    mutationFn: (input: TrustToolInput) =>
      orpc.automation.trustTool.call(input),
    onSuccess: async ({ tool }, { repoId, name }) => {
      if (tool !== null) {
        queryClient.setQueryData<TriggerTools>(
          triggerToolsQuery().queryKey,
          (known) =>
            known === undefined
              ? known
              : {
                  tools: known.tools.map((one) =>
                    one.level === tool.level &&
                    one.repoId === tool.repoId &&
                    one.name === tool.name
                      ? tool
                      : one,
                  ),
                },
        );
      }
      void queryClient.invalidateQueries({ queryKey: orpc.tool.groups.key() });
      await queryClient.invalidateQueries({
        queryKey: toolQuery({ repoId, name }).queryKey,
      });
    },
  });
}
