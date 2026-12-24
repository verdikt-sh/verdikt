import type { MoveTaskInput, TaskList } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { reorderTasks, undoMove } from "~/features/sidebar/lib/tree-drop";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

export function useMoveTask() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.move.mutationKey(),
      call: (move: MoveTaskInput) => orpc.task.move.call(move),
      apply: (list: TaskList, move) => ({
        ...list,
        tasks: reorderTasks(list.tasks, move),
      }),
      revert: (list, { input, before }) => {
        const undo = undoMove(before.tasks, input);
        return undo === null
          ? list
          : { ...list, tasks: reorderTasks(list.tasks, undo) };
      },
    }),
  );
}
