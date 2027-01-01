import type { MemberTaskView } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { memberTaskQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type Pin = { isPinned: boolean; documentIds: readonly string[] };

function withPins(
  view: MemberTaskView,
  pinOf: (documentId: string) => boolean | undefined,
): MemberTaskView {
  return view === null
    ? null
    : {
        ...view,
        documents: view.documents.map((document) => {
          const isPinned = pinOf(document.id);
          return document.keeping === null || isPinned === undefined
            ? document
            : { ...document, keeping: { ...document.keeping, isPinned } };
        }),
      };
}

function pinsBefore(before: MemberTaskView): ReadonlyMap<string, boolean> {
  return new Map(
    (before?.documents ?? []).flatMap(({ id, keeping }) =>
      keeping === null ? [] : [[id, keeping.isPinned]],
    ),
  );
}

function pinnedItems(taskId: string, { isPinned, documentIds }: Pin) {
  const ids = [`task:${taskId}`, ...(isPinned ? [] : documentIds)];
  return ids.map((id) => ({ kind: "member-documents" as const, id }));
}

export function useAlwaysKeepDocuments({
  taskId,
  onError,
}: {
  taskId: string;
  onError: (error: Error) => void;
}) {
  const queryClient = useQueryClient();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: memberTaskQuery(taskId).queryKey,
      mutationKey: [...orpc.deviceStorage.changeChoices.mutationKey(), taskId],
      serializedBy: () => taskId,
      call: (pin: Pin) =>
        orpc.deviceStorage.changeChoices.call({
          change: {
            type: pin.isPinned ? "pin" : "unpin",
            items: pinnedItems(taskId, pin),
          },
        }),
      apply: (view: MemberTaskView, { isPinned }) =>
        withPins(view, () => isPinned),
      revert: (view, { before }) => {
        const pins = pinsBefore(before);
        return withPins(view, (id) => pins.get(id));
      },
    }),
    onError,
  });
}
