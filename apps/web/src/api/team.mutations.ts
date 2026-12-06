import type { PutDownInput, TaskList } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import {
  type PickUp,
  pickingUpTask,
  withoutTask,
  withTaskBack,
  withTaskOnTop,
} from "~/lib/task-cache";

export function usePickUpTask() {
  const queryClient = useQueryClient();
  const { current } = useShownSpace();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.team.pickUp.mutationKey(),
      call: ({ taskId, repoId }: PickUp) =>
        orpc.team.pickUp.call({ taskId, repoId }),
      apply: (list: TaskList, pickUp) =>
        withTaskOnTop(list, pickingUpTask({ ...pickUp, orgId: current })),
      revert: (list, { input, before }) =>
        before.tasks.some(({ id }) => id === input.taskId)
          ? list
          : withoutTask(list, input.taskId),
    }),
  );
}

export function usePutDownTask() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.team.putDown.mutationKey(),
      call: ({ taskId }: PutDownInput) => orpc.team.putDown.call({ taskId }),
      apply: (list: TaskList, { taskId }) => withoutTask(list, taskId),
      revert: (list, { input, before }) =>
        withTaskBack(list, { taskId: input.taskId, before }),
    }),
  );
}
