import type { ListedLocalFile, LocalDiscarded } from "@repo/sdk";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import { notify } from "~/lib/notify";

const OUTCOMES = {
  changed: "put back",
  deleted: "put back",
  new: "deleted",
} as const satisfies Record<ListedLocalFile["change"], string>;

type Asked = { opener: HTMLElement; files: ListedLocalFile[] };

export function FileList({
  label,
  files,
}: {
  label: string;
  files: readonly ListedLocalFile[];
}) {
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={label}
      className="max-h-48 overflow-y-auto rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <ul>
        {files.map(({ path, change }) => (
          <li
            key={path}
            className="flex items-baseline justify-between gap-3 border-b px-3 py-1.5 last:border-b-0"
          >
            <span className="min-w-0 font-mono text-command wrap-anywhere">
              {path}
            </span>
            <span className="shrink-0 text-detail-muted">
              {OUTCOMES[change]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function notifyKept({ kept }: LocalDiscarded): void {
  if (kept > 0) {
    notify("FLOW.FILES_CHANGED_SINCE");
  }
}

export function DiscardFilesButton({
  label,
  title,
  description,
  files,
  pending,
  onDiscard,
}: {
  label: string;
  title: string;
  description: (files: readonly ListedLocalFile[]) => string;
  files: readonly ListedLocalFile[];
  pending: boolean;
  onDiscard: (files: ListedLocalFile[]) => void;
}) {
  const [asked, setAsked] = useState<Asked | null>(null);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={(event) => {
          setAsked({
            opener: event.currentTarget,
            files: files.map(({ path, change, digest }) => ({
              path,
              change,
              digest,
            })),
          });
        }}
      >
        {label}
      </Button>
      {asked !== null && (
        <ConfirmDialog
          title={title}
          description={description(asked.files)}
          confirmLabel="Discard"
          focus={{ opener: asked.opener, moveOn: () => undefined }}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            onDiscard(asked.files);
          }}
        >
          {asked.files.length > 0 && (
            <FileList label="Files Discard touches" files={asked.files} />
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
