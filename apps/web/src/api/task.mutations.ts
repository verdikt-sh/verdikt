import type {
  ArchiveTaskInput,
  LabelledTasks,
  MoveTaskToOrganisationInput,
  MoveTaskToPersonalInput,
  RenameTaskInput,
  RestoredTask,
  RestoreTaskInput,
  RestoreWorktreeInput,
  RetryWorktreeInput,
  Task,
  TaskList,
  TurnTaskInput,
} from "@repo/sdk";
import type {
  ChangeFlowInput,
  NewFlowInput,
  WriteToolInput,
} from "@repo/sdk/task";
import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { invalidateArchived, takeOutArchivedRun } from "~/lib/archived-queries";
import { orpc } from "~/lib/host";
import {
  archivedQuery,
  cancelRestoreReads,
  invalidatePresence,
  restoreRunQuery,
  taskListQuery,
} from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";
import { withTaskLabels } from "~/lib/label-cache";
import { taskLabelsQuery } from "~/lib/label-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import {
  creatingTask,
  forgetScriptRuns,
  withOrganisation,
  withoutArchivedTask,
  withoutTask,
  withPinned,
  withTask,
  withTaskBack,
  withTaskOnTop,
  withTaskState,
  withWorktreeMade,
  type NewTask,
} from "~/lib/task-cache";
import { withNewTitle, withOldTitle } from "~/lib/title-cache";
import { CHANGES_NOTHING, type UnsavedChange } from "~/lib/unsaved-changes";

export type TaskPin = { taskId: string; pinned: boolean };

async function changeLabels(
  queryClient: QueryClient,
  {
    space,
    change,
  }: { space: Space; change: (tasks: LabelledTasks) => LabelledTasks },
): Promise<void> {
  const { queryKey } = taskLabelsQuery(space);
  if (queryClient.getQueryData(queryKey) === undefined) {
    return;
  }
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData<LabelledTasks>(queryKey, (tasks) =>
    tasks === undefined ? tasks : change(tasks),
  );
}

function creationOf(
  variables: unknown,
): { id: string; labelled: boolean } | null {
  return typeof variables === "object" &&
    variables !== null &&
    "id" in variables &&
    typeof variables.id === "string" &&
    "labels" in variables &&
    Array.isArray(variables.labels)
    ? { id: variables.id, labelled: variables.labels.length > 0 }
    : null;
}

async function isListed(taskId: string, signal: AbortSignal): Promise<boolean> {
  const { tasks } = await orpc.task.list.call(undefined, { signal });
  return tasks.some(({ id }) => id === taskId);
}

function changesOfCreation(variables: unknown): UnsavedChange[] | null {
  const creation = creationOf(variables);
  if (creation === null) {
    return null;
  }
  const row = {
    queryKey: taskListQuery().queryKey,
    isSaved: (signal: AbortSignal) => isListed(creation.id, signal),
  };
  return creation.labelled ? [row, { queryKey: orpc.label.key() }] : [row];
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  const { queryKey } = taskListQuery();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey,
      mutationKey: orpc.task.create.mutationKey(),
      call: ({
        id,
        prompt,
        inputs,
        from,
        startRef,
        repoId,
        withoutTools,
        askToolsOf,
        stepsAgent,
        orgId,
        session,
        labels,
      }: NewTask) =>
        orpc.task.create.call({
          id,
          prompt,
          inputs,
          from,
          startRef,
          repoId,
          withoutTools,
          askToolsOf,
          stepsAgent,
          orgId,
          session,
          labels,
        }),
      apply: (list: TaskList, task) => ({
        ...list,
        tasks: [creatingTask(task), ...list.tasks],
      }),
      revert: (list, { input }) => withoutTask(list, input.id),
    }),
    meta: { unsavedChanges: changesOfCreation },
    onSuccess: (created) => {
      queryClient.setQueryData<TaskList>(queryKey, (list) =>
        list === undefined ? list : withWorktreeMade(list, created),
      );
    },
    onMutate: async ({ id, orgId, labels }: NewTask) => {
      if (labels.length > 0) {
        await changeLabels(queryClient, {
          space: orgId,
          change: (tasks) =>
            withTaskLabels(tasks, { taskId: id, set: labels, remove: [] }),
        });
      }
    },
    onError: async (_error, { id, orgId, labels }) => {
      if (labels.length > 0) {
        await changeLabels(queryClient, {
          space: orgId,
          change: ({ tasks }) => ({
            tasks: tasks.filter(({ taskId }) => taskId !== id),
          }),
        });
      }
    },
  });
}

export function useRenameTask() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.rename.mutationKey(),
      call: (rename: RenameTaskInput) => orpc.task.rename.call(rename),
      apply: (list: TaskList, { taskId, title }) =>
        withNewTitle(list, { taskId, sessionId: null, title }),
      revert: (list, { input, before }) =>
        withOldTitle(list, { input: { ...input, sessionId: null }, before }),
    }),
  );
}

export function useTurnTask() {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.turn.mutationKey(),
      serializedBy: ({ taskId }) => taskId,
      call: (turn: TurnTaskInput) => orpc.task.turn.call(turn),
      apply: (list: TaskList, { taskId, state }) =>
        withTaskState(list, { taskId, from: null, to: state }),
      revert: (list, { input, before }) => {
        const old = before.tasks.find((task) => task.id === input.taskId);
        return old === undefined
          ? list
          : withTaskState(list, {
              taskId: input.taskId,
              from: input.state,
              to: old.state,
            });
      },
    }),
    onSuccess: (_answer: null, { taskId }: TurnTaskInput) => {
      forgetScriptRuns(queryClient, taskId);
    },
  });
}

export function usePinTask() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.pin.mutationKey(),
      serializedBy: ({ taskId }) => taskId,
      call: ({ taskId, pinned }: TaskPin) =>
        pinned
          ? orpc.task.pin.call({ taskId })
          : orpc.task.unpin.call({ taskId }),
      apply: (list: TaskList, pin) => withPinned(list, pin),
      revert: (list, { input }) =>
        withPinned(list, { taskId: input.taskId, pinned: !input.pinned }),
    }),
  );
}

export function useMoveTaskToOrganisation() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.moveToOrganisation.mutationKey(),
      call: (input: MoveTaskToOrganisationInput) =>
        orpc.task.moveToOrganisation.call(input),
      apply: (list: TaskList, input) => withOrganisation(list, input),
      revert: (list, { input }) =>
        withOrganisation(list, { taskId: input.taskId, orgId: null }),
    }),
  );
}

export function useMoveTaskToPersonal() {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.moveToPersonal.mutationKey(),
      call: ({ taskId }: MoveTaskToPersonalInput & { from: string }) =>
        orpc.task.moveToPersonal.call({ taskId }),
      apply: (list: TaskList, { taskId }) =>
        withOrganisation(list, { taskId, orgId: null }),
      revert: (list, { input }) =>
        withOrganisation(list, { taskId: input.taskId, orgId: input.from }),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.comment.key() });
    },
  });
}

export function useArchiveTask() {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskListQuery().queryKey,
      mutationKey: orpc.task.archive.mutationKey(),
      call: ({ taskId }: ArchiveTaskInput) =>
        orpc.task.archive.call({ taskId }),
      apply: (list: TaskList, { taskId }) => withoutTask(list, taskId),
      revert: (list, { input, before }) =>
        withTaskBack(list, { taskId: input.taskId, before }),
    }),
    onSuccess: (_answer: null, { taskId }: ArchiveTaskInput) => {
      void invalidateArchived(queryClient);
      forgetScriptRuns(queryClient, taskId);
    },
  });
}

export function useArchiveSettled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.archiveSettled.mutationKey(),
    meta: CHANGES_NOTHING,
    mutationFn: ({ taskId }: ArchiveTaskInput) =>
      orpc.task.archiveSettled.call({ taskId }),
    onSettled: () => invalidateArchived(queryClient),
  });
}

function restoreOptions(
  queryClient: QueryClient,
  putBack: (task: Task) => Promise<void>,
) {
  return {
    mutationKey: orpc.task.restore.mutationKey(),
    mutationFn: ({ taskId }: RestoreTaskInput) =>
      orpc.task.restore.call({ taskId }),
    onMutate: async ({ taskId }: RestoreTaskInput) => {
      await cancelRestoreReads(queryClient);
      queryClient.setQueryData(archivedQuery().queryKey, (list) =>
        list === undefined ? list : withoutArchivedTask(list, taskId),
      );
      await takeOutArchivedRun(queryClient, taskId);
    },
    onSuccess: async ({ task }: RestoredTask) => {
      await cancelRestoreReads(queryClient);
      await putBack(task);
      forgetScriptRuns(queryClient, task.id);
      void queryClient.resetQueries({
        queryKey: restoreRunQuery(task.id).queryKey,
      });
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    },
    onSettled: () => {
      void invalidateArchived(queryClient);
    },
  };
}

export function useRestoreTask() {
  const queryClient = useQueryClient();
  return useMutation(
    restoreOptions(queryClient, (task) => {
      queryClient.setQueryData(taskListQuery().queryKey, (list) =>
        list === undefined ? list : withTaskOnTop(list, task),
      );
      return Promise.resolve();
    }),
  );
}

export function useRestoreConversationTask() {
  const queryClient = useQueryClient();
  return useMutation(
    restoreOptions(queryClient, async () => {
      await queryClient.query({ ...taskListQuery(), staleTime: 0 });
    }),
  );
}

export function useRestoreWorktree() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.restoreWorktree.mutationKey(),
    mutationFn: ({ taskId, branch }: RestoreWorktreeInput) =>
      orpc.task.restoreWorktree.call({ taskId, branch }),
    onSuccess: async ({ task }: RestoredTask) => {
      await queryClient.cancelQueries({ queryKey: taskListQuery().queryKey });
      queryClient.setQueryData(taskListQuery().queryKey, (list) =>
        list === undefined ? list : withTask(list, task),
      );
      forgetScriptRuns(queryClient, task.id);
      void queryClient.resetQueries({
        queryKey: restoreRunQuery(task.id).queryKey,
      });
      void invalidatePresence(queryClient, task.id);
    },
    onError: (_error, { taskId }) => {
      void queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: restoreRunQuery(taskId).queryKey,
      });
      void invalidatePresence(queryClient, taskId);
    },
  });
}

export function useRetryWorktree() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.retryWorktree.mutationKey(),
    mutationFn: ({ taskId }: RetryWorktreeInput) =>
      orpc.task.retryWorktree.call({ taskId }),
    onSuccess: (_done, { taskId }) => {
      forgetScriptRuns(queryClient, taskId);
      void invalidatePresence(queryClient, taskId);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
  });
}

function taskIdOf(variables: unknown): string | null {
  return typeof variables === "object" &&
    variables !== null &&
    "taskId" in variables &&
    typeof variables.taskId === "string"
    ? variables.taskId
    : null;
}

export function useTaskRestoring(): (taskId: string) => boolean {
  const queryClient = useQueryClient();
  return (taskId) =>
    [orpc.task.restore.mutationKey(), orpc.task.restoreWorktree.mutationKey()]
      .map((mutationKey) =>
        queryClient.isMutating({
          mutationKey,
          predicate: ({ state }) => taskIdOf(state.variables) === taskId,
        }),
      )
      .some((count) => count > 0);
}

export function useTasksBeingRestored(): readonly string[] {
  return useMutationState({
    filters: {
      mutationKey: orpc.task.restore.mutationKey(),
      status: "pending",
    },
    select: ({ state }) => taskIdOf(state.variables),
  }).filter((id) => id !== null);
}

export function useRestoreSettled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.restoreSettled.mutationKey(),
    meta: CHANGES_NOTHING,
    mutationFn: ({ taskId }: RestoreTaskInput) =>
      orpc.task.restoreSettled.call({ taskId }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
  });
}

export function useAskNewFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.newFlow.mutationKey(),
    mutationFn: (input: NewFlowInput) => orpc.task.newFlow.call(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
        queryClient.invalidateQueries({ queryKey: orpc.flow.key() }),
      ]);
    },
  });
}

export function useWriteTool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.writeTool.mutationKey(),
    mutationFn: (input: WriteToolInput) => orpc.task.writeTool.call(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    },
  });
}

export function useChangeFlow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.task.changeFlow.mutationKey(),
    mutationFn: (input: ChangeFlowInput) => orpc.task.changeFlow.call(input),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: orpc.flow.changes.key() });
      await queryClient.invalidateQueries({
        queryKey: taskListQuery().queryKey,
      });
    },
  });
}
