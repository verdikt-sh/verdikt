import type { CreateSessionInput, PutDownInput, TaskList } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { startWithoutItsPage } from "~/lib/session-start";
import {
  creatingSession,
  type PickUp,
  pickingUpTask,
  withoutTask,
  withTaskBack,
  withTaskOnTop,
} from "~/lib/task-cache";

export type MemberSessionStart = PickUp & { session: CreateSessionInput };

export function useStartMemberSession() {
  const queryClient = useQueryClient();
  const { current } = useShownSpace();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.team.pickUp.mutationKey(),
      call: async ({ taskId, repoId, session }: MemberSessionStart) => {
        await orpc.team.pickUp.call({ taskId, repoId });
        const created = await orpc.session.create.call(session);
        startWithoutItsPage(session.id);
        return created;
      },
      apply: (list: TaskList, { session, ...pickUp }) =>
        withTaskOnTop(list, {
          ...pickingUpTask({ ...pickUp, orgId: current }),
          sessions: [creatingSession(session)],
        }),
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
