import type { DocumentList } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { documentListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type Refused = { onError: (error: unknown) => void };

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
): (path: string, refused: Refused) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation(deleteWrite(queryClient, taskId));
  return (path, refused) => {
    mutate(path, refused);
  };
}
