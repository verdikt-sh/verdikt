import type { TaskList } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import {
  type PickUp,
  pickingUpTask,
  withoutTask,
  withTaskOnTop,
} from "~/lib/task-cache";

export function usePickUpTask() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.team.pickUp.mutationKey(),
      call: ({ taskId, repoId }: PickUp) =>
        orpc.team.pickUp.call({ taskId, repoId }),
      apply: (list: TaskList, pickUp) =>
        withTaskOnTop(list, pickingUpTask(pickUp)),
      revert: (list, { input, before }) =>
        before.tasks.some(({ id }) => id === input.taskId)
          ? list
          : withoutTask(list, input.taskId),
    }),
  );
}
