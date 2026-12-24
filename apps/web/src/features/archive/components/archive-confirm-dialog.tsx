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
import { useConfirmDialog } from "~/hooks/use-confirm";
import { formatCount } from "~/lib/format";
import { LANES_LOST } from "~/lib/lanes";

type UnfinishedFlows = { flows: readonly string[]; lanes: boolean };

type ArchiveConfirmDialogProps = {
  task: Task;
  documents: number | null;
  uncommitted: Uncommitted | undefined;
  teardown: boolean;
  unfinished: UnfinishedFlows | null;
  onClose: () => void;
  onConfirm: () => void;
};

function documentsOf(count: number | null): string {
  if (count === null) {
    return "documents";
  }
  return `${formatCount(count)} ${count === 1 ? "document" : "documents"}`;
}

function stopOf(unfinished: UnfinishedFlows | null): string | null {
  if (unfinished === null) {
    return "A flow that is not finished will be stopped, with its sessions.";
  }
  const { flows, lanes } = unfinished;
  if (flows.length === 0) {
    return null;
  }
  const stop =
    flows.length === 1
      ? `The flow ${flows.join()} is not finished: it will be stopped, with its sessions.`
      : `The flows ${flows.join(", ")} are not finished: they will be stopped, with their sessions.`;
  return lanes ? `${stop} ${LANES_LOST}` : stop;
}

function keptOf(uncommitted: Uncommitted | undefined): string | null {
  if (uncommitted === undefined || uncommitted.kind === "none") {
    return null;
  }
  if (uncommitted.kind === "unknown") {
    return "Uncommitted files are kept, and come back if you restore the task.";
  }
  const { total } = uncommitted;
  if (total === 0) {
    return null;
  }
  return total === 1
    ? "1 uncommitted file is kept, and comes back if you restore the task."
    : `${formatCount(total)} uncommitted files are kept, and come back if you restore the task.`;
}

function StopWarning({
  unfinished,
}: Pick<ArchiveConfirmDialogProps, "unfinished">) {
  const stop = stopOf(unfinished);
  return stop === null ? null : (
    <>
      {" "}
      <span className="text-destructive">{stop}</span>
    </>
  );
}

function CheckoutDescription({
  task,
  unfinished,
}: Pick<ArchiveConfirmDialogProps, "task" | "unfinished">) {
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
      <StopWarning unfinished={unfinished} />
    </>
  );
}

function TaskDescription({
  task,
  documents,
  uncommitted,
  teardown,
  unfinished,
}: Pick<
  ArchiveConfirmDialogProps,
  "task" | "documents" | "uncommitted" | "teardown" | "unfinished"
>) {
  if (task.worktree.kind === "checkout") {
    return <CheckoutDescription task={task} unfinished={unfinished} />;
  }
  const kept = keptOf(uncommitted);
  return (
    <>
      {teardown ? (
        <>
          Runs <span className="font-mono text-code-line">teardown</span>, keeps
        </>
      ) : (
        "Keeps"
      )}{" "}
      a copy of its {documentsOf(documents)} and deletes the worktree.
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
      <StopWarning unfinished={unfinished} />
      {kept !== null && ` ${kept}`}
    </>
  );
}

export function ArchiveConfirmDialog({
  task,
  documents,
  uncommitted,
  teardown,
  unfinished,
  onClose,
  onConfirm,
}: ArchiveConfirmDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  useConfirmDialog(onConfirm, true);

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
              teardown={teardown}
              unfinished={unfinished}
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
