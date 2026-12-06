import type { DocumentList, DocumentOffer } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import {
  type AddedPath,
  type RemovedPath,
  withAdded,
  withoutAdded,
  withOffer,
  withoutOffer,
} from "~/features/reader/lib/outside-documents";
import { orpc } from "~/lib/host";
import { documentListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type Refused = { onError: (error: unknown) => void };
type DeleteOutcome = {
  onDeleted: (path: string) => void;
  onFailed: (path: string, error: unknown) => void;
};

type TakenOffers = Map<string, DocumentOffer>;

type OutsideDocumentWrites = {
  add: (added: AddedPath, refused: Refused) => void;
  undoAdd: (path: string, refused: Refused) => void;
  dismiss: (path: string, refused: Refused) => void;
};

function outsideKey(taskId: string) {
  return ["document", "outside", taskId] as const;
}

function addWrite(
  queryClient: QueryClient,
  { taskId, taken }: { taskId: string; taken: TakenOffers },
) {
  return optimisticMutation(queryClient, {
    queryKey: documentListQuery(taskId).queryKey,
    mutationKey: outsideKey(taskId),
    serialized: true,
    call: ({ path }: AddedPath) => orpc.document.add.call({ taskId, path }),
    apply: (list: DocumentList, added) => {
      const offer = list.offers.find((one) => one.path === added.path);
      if (offer !== undefined) taken.set(added.path, offer);
      return withAdded(list, added);
    },
    revert: (list, { input, before }) => {
      if (before.documents.some((document) => document.path === input.path)) {
        return list;
      }
      const offer =
        before.offers.find((one) => one.path === input.path) ?? null;
      return withoutAdded(list, { path: input.path, offer });
    },
  });
}

function removeAddedWrite(queryClient: QueryClient, taskId: string) {
  return optimisticMutation(queryClient, {
    queryKey: documentListQuery(taskId).queryKey,
    mutationKey: outsideKey(taskId),
    serialized: true,
    call: ({ path }: RemovedPath) =>
      orpc.document.removeAdded.call({ taskId, path }),
    apply: (list: DocumentList, removed) => withoutAdded(list, removed),
    revert: (list, { input, before }) => {
      const was = before.documents.find(
        (document) => document.path === input.path,
      );
      const addedAt = was?.addedAt ?? null;
      if (addedAt === null) return list;
      return withAdded(list, { path: input.path, at: addedAt });
    },
  });
}

function dismissWrite(queryClient: QueryClient, taskId: string) {
  return optimisticMutation(queryClient, {
    queryKey: documentListQuery(taskId).queryKey,
    mutationKey: outsideKey(taskId),
    serialized: true,
    call: (path: string) => orpc.document.dismissOffer.call({ taskId, path }),
    apply: (list: DocumentList, path) => withoutOffer(list, path),
    revert: (list, { input, before }) => {
      const offer = before.offers.find((one) => one.path === input) ?? null;
      return offer === null ? list : withOffer(list, offer);
    },
  });
}

function withoutDocument(list: DocumentList, path: string): DocumentList {
  return {
    ...list,
    documents: list.documents.filter((document) => document.path !== path),
  };
}

function withDocumentBack(
  list: DocumentList,
  { input, before }: { input: string; before: DocumentList },
): DocumentList {
  const index = before.documents.findIndex(
    (document) => document.path === input,
  );
  const was = before.documents[index];
  if (
    was === undefined ||
    list.documents.some((document) => document.path === input)
  ) {
    return list;
  }
  return { ...list, documents: list.documents.toSpliced(index, 0, was) };
}

function deleteWrite(queryClient: QueryClient, taskId: string) {
  return optimisticMutation(queryClient, {
    queryKey: documentListQuery(taskId).queryKey,
    mutationKey: ["document", "delete", taskId],
    call: (path: string) => orpc.document.delete.call({ taskId, path }),
    apply: withoutDocument,
    revert: withDocumentBack,
  });
}

export function useDocumentDelete(
  taskId: string,
  { onDeleted, onFailed }: DeleteOutcome,
): (path: string) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    ...deleteWrite(queryClient, taskId),
    onSuccess: (_output: unknown, path: string) => {
      onDeleted(path);
    },
    onError: (error: unknown, path: string) => {
      onFailed(path, error);
    },
  });
  return (path) => {
    mutate(path);
  };
}

export function useOutsideDocumentWrites(
  taskId: string,
): OutsideDocumentWrites {
  const queryClient = useQueryClient();
  const [taken] = useState<TakenOffers>(() => new Map());
  const { mutate: add } = useMutation(addWrite(queryClient, { taskId, taken }));
  const { mutate: removeAdded } = useMutation(
    removeAddedWrite(queryClient, taskId),
  );
  const { mutate: dismiss } = useMutation(dismissWrite(queryClient, taskId));
  return {
    add: (added, refused) => {
      add(added, refused);
    },
    undoAdd: (path, refused) => {
      const offer = taken.get(path) ?? null;
      taken.delete(path);
      removeAdded({ path, offer }, refused);
    },
    dismiss: (path, refused) => {
      dismiss(path, refused);
    },
  };
}
