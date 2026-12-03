import type { Document } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useState } from "react";

import { useDocumentDelete } from "~/features/reader/api/document.mutations";
import { fileName } from "~/features/reader/lib/file-path";
import { isAdded } from "~/features/reader/lib/outside-documents";
import { notify } from "~/lib/notify";

export type PendingDeletion = {
  path: string;
  opener: HTMLElement | null;
};

export type DocumentDeletion = {
  deletable: (path: string) => boolean;
  ask: (path: string, opener: HTMLElement | null) => void;
};

type DocumentDeletionInput = {
  taskId: string;
  documents: readonly Document[] | null;
  enabled: boolean;
  onDeleted: (path: string) => void;
};

function deletablePaths(
  documents: readonly Document[] | null,
): ReadonlySet<string> {
  return new Set(
    (documents ?? [])
      .filter((document) => !document.initialPrompt && !isAdded(document))
      .map((document) => document.path),
  );
}

export function useDocumentDeletion({
  taskId,
  documents,
  enabled,
  onDeleted,
}: DocumentDeletionInput) {
  const remove = useDocumentDelete(taskId);
  const [pending, setPending] = useState<PendingDeletion | null>(null);
  const paths = deletablePaths(documents);
  const deletion: DocumentDeletion | undefined = enabled
    ? {
        deletable: (path) => paths.has(path),
        ask: (path, opener) => {
          setPending({ path, opener });
        },
      }
    : undefined;
  return {
    deletion,
    pending,
    close: () => {
      setPending(null);
    },
    confirm: (path: string) => {
      onDeleted(path);
      remove(path, {
        onError: (error) => {
          notify(exceptionCodeOf(error) ?? "UNEXPECTED", {
            file: fileName(path),
          });
        },
      });
    },
  };
}
