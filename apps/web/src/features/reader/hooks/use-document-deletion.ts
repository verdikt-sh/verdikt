import { useState } from "react";

import {
  type DeletedVersion,
  useDocumentDelete,
} from "~/features/reader/api/document.mutations";
import {
  isDeletable,
  versionAt,
  type VersionedDocument,
} from "~/lib/document-versions";
import { notifyFailure } from "~/lib/notify";

export type PendingDeletion = DeletedVersion & {
  label: string;
  others: number;
  opener: HTMLElement | null;
};

export type DocumentDeletion = {
  deletable: (path: string) => boolean;
  ask: (path: string, opener: HTMLElement | null) => void;
};

type DocumentDeletionInput = {
  taskId: string;
  documents: readonly VersionedDocument[] | null;
  enabled: boolean;
  onDeleted: (version: DeletedVersion) => void;
};

export function useDocumentDeletion({
  taskId,
  documents,
  enabled,
  onDeleted,
}: DocumentDeletionInput) {
  const remove = useDocumentDelete(taskId, {
    onDeleted,
    onFailed: ({ name }, error) => {
      notifyFailure(error, {
        code: "UNEXPECTED",
        values: { file: name },
      });
    },
  });
  const [pending, setPending] = useState<PendingDeletion | null>(null);
  const shownAt = (path: string) => versionAt(documents ?? [], path);
  const deletion: DocumentDeletion | undefined = enabled
    ? {
        deletable: (path) => {
          const shown = shownAt(path);
          return shown !== null && isDeletable(shown.version);
        },
        ask: (path, opener) => {
          const shown = shownAt(path);
          if (shown === null) return;
          const { document, version } = shown;
          const others = document.versions.filter((one) => one !== version);
          setPending({
            name: document.name,
            files: version.files,
            next: others[0]?.path ?? null,
            label: version.label,
            others: others.length,
            opener,
          });
        },
      }
    : undefined;
  return {
    deletion,
    pending,
    close: () => {
      setPending(null);
    },
    confirm: remove,
  };
}
