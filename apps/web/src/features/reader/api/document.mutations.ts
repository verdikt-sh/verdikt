import type { Document, DocumentList } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { documentListQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

export type DeletedVersion = {
  name: string;
  files: readonly string[];
  next: string | null;
};

type DeleteOutcome = {
  onDeleted: (version: DeletedVersion) => void;
  onFailed: (version: DeletedVersion, error: unknown) => void;
};

const LISTS = ["documents", "variantDocuments"] as const;

function changed(
  change: (key: (typeof LISTS)[number]) => Document[],
): DocumentList {
  const [documents, variantDocuments] = LISTS;
  return {
    documents: change(documents),
    variantDocuments: change(variantDocuments),
  };
}

function withoutVersion(
  list: DocumentList,
  { files }: DeletedVersion,
): DocumentList {
  return changed((key) =>
    list[key].filter(({ path }) => !files.includes(path)),
  );
}

function withVersionBack(
  list: DocumentList,
  { input, before }: { input: DeletedVersion; before: DocumentList },
): DocumentList {
  return changed((key) =>
    before[key].reduce<Document[]>(
      (documents, was, index) =>
        input.files.includes(was.path) &&
        documents.every(({ path }) => path !== was.path)
          ? documents.toSpliced(index, 0, was)
          : documents,
      list[key],
    ),
  );
}

function deleteWrite(queryClient: QueryClient, taskId: string) {
  return optimisticMutation(queryClient, {
    queryKey: documentListQuery(taskId).queryKey,
    mutationKey: ["document", "delete", taskId],
    call: ({ files }: DeletedVersion) =>
      orpc.document.delete.call({ taskId, paths: [...files] }),
    apply: withoutVersion,
    revert: withVersionBack,
  });
}

export function useDocumentDelete(
  taskId: string,
  { onDeleted, onFailed }: DeleteOutcome,
): (version: DeletedVersion) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    ...deleteWrite(queryClient, taskId),
    onSuccess: (_output: unknown, version: DeletedVersion) => {
      onDeleted(version);
    },
    onError: (error: unknown, version: DeletedVersion) => {
      onFailed(version, error);
    },
  });
  return (version) => {
    mutate(version);
  };
}
