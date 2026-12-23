import type { Task, Uncommitted } from "@repo/sdk";
import { useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { useConfirm } from "~/hooks/use-confirm";
import { formatCount } from "~/lib/format";

type ArchiveConfirmDialogProps = {
  task: Task;
  documents: number | null;
  uncommitted: Uncommitted | undefined;
  onClose: () => void;
  onConfirm: () => void;
};

function documentsOf(count: number | null): string {
  if (count === null) {
    return "documents";
  }
  return `${formatCount(count)} ${count === 1 ? "document" : "documents"}`;
}

function lossOf(uncommitted: Uncommitted | undefined): string | null {
  if (uncommitted === undefined || uncommitted.kind === "none") {
    return null;
  }
  if (uncommitted.kind === "unknown") {
    return "Uncommitted files could not be listed: anything uncommitted will be lost.";
  }
  const { total } = uncommitted;
  if (total === 0) {
    return null;
  }
  return `${formatCount(total)} uncommitted ${total === 1 ? "file" : "files"} will be lost.`;
}

function CheckoutDescription({
  task,
}: Pick<ArchiveConfirmDialogProps, "task">) {
  return (
    <>
      This task works in the folder of {task.repoName} itself. The folder,{" "}
      {task.branch !== null && (
        <>
          its branch{" "}
          <span className="font-mono text-code-line text-foreground">
            {task.branch}
          </span>{" "}
        </>
      )}
      and its uncommitted files are kept as they are.
    </>
  );
}

function TaskDescription({
  task,
  documents,
  uncommitted,
}: Pick<ArchiveConfirmDialogProps, "task" | "documents" | "uncommitted">) {
  if (task.worktree.kind === "checkout") {
    return <CheckoutDescription task={task} />;
  }
  const loss = lossOf(uncommitted);
  return (
    <>
      Runs <span className="font-mono text-code-line">teardown</span>, keeps a
      copy of its {documentsOf(documents)} and deletes the worktree.
      {task.branch !== null && (
        <>
          {" "}
          The branch{" "}
          <span className="font-mono text-code-line text-foreground">
            {task.branch}
          </span>{" "}
          is kept.
        </>
      )}
      {loss !== null && (
        <>
          {" "}
          <span className="text-destructive">{loss}</span>
        </>
      )}
    </>
  );
}

export function ArchiveConfirmDialog({
  task,
  documents,
  uncommitted,
  onClose,
  onConfirm,
}: ArchiveConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useConfirm(onConfirm, true);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        returnFocusTo={opener}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            {`Archive task “${task.title}”?`}
          </DialogTitle>
          <DialogDescription scale="dialog">
            <TaskDescription
              task={task}
              documents={documents}
              uncommitted={uncommitted}
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-0">
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" size="sm" onClick={onConfirm}>
            Archive
            <ShortcutHint
              id="confirm"
              tone="on-destructive"
              className="ml-0.5"
            />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
