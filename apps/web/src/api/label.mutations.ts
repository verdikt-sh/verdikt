import type {
  DismissFoundLabelInput,
  HideLabelInput,
  LabelledTasks,
  RenameLabelInput,
  SetLabelsInput,
  UndoLabelNamesInput,
} from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import type { Space } from "~/lib/in-space";
import {
  withFoundDismissed,
  withFoundDismissedBack,
  withLabelHidden,
  withLabelHiddenBack,
  withTaskLabels,
  withTaskLabelsBack,
} from "~/lib/label-cache";
import { taskLabelsQuery } from "~/lib/label-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

function rereadLabels(queryClient: QueryClient) {
  return () => {
    if (queryClient.isMutating({ mutationKey: orpc.label.key() }) === 1) {
      void queryClient.invalidateQueries({ queryKey: orpc.label.key() });
    }
  };
}

export function useSetLabels(space: Space) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskLabelsQuery(space).queryKey,
      mutationKey: orpc.label.set.mutationKey(),
      serializedBy: ({ taskId }) => taskId,
      call: (input: SetLabelsInput) => orpc.label.set.call(input),
      apply: (tasks: LabelledTasks, input) => withTaskLabels(tasks, input),
      revert: withTaskLabelsBack,
    }),
    onSettled: rereadLabels(queryClient),
  });
}

export function useDismissFoundLabel(space: Space) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskLabelsQuery(space).queryKey,
      mutationKey: orpc.label.dismissFound.mutationKey(),
      call: (input: DismissFoundLabelInput) =>
        orpc.label.dismissFound.call(input),
      apply: (tasks: LabelledTasks, input) => withFoundDismissed(tasks, input),
      revert: withFoundDismissedBack,
    }),
    onSettled: rereadLabels(queryClient),
  });
}

export function useRenameLabel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.label.rename.mutationKey(),
    mutationFn: (input: RenameLabelInput) => orpc.label.rename.call(input),
    onSettled: rereadLabels(queryClient),
  });
}

export function useHideLabel(space: Space) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: taskLabelsQuery(space).queryKey,
      mutationKey: orpc.label.hide.mutationKey(),
      call: (input: HideLabelInput) => orpc.label.hide.call(input),
      apply: (tasks: LabelledTasks, input) => withLabelHidden(tasks, input),
      revert: withLabelHiddenBack,
    }),
    onSettled: rereadLabels(queryClient),
  });
}

export function useUndoLabelNames() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.label.undoNames.mutationKey(),
    mutationFn: (input: UndoLabelNamesInput) =>
      orpc.label.undoNames.call(input),
    onSettled: rereadLabels(queryClient),
  });
}
