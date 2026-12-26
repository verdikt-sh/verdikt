import type {
  RunCodeAt,
  RunCodeCounts,
  WorkFromView,
} from "@repo/sdk/checkpoint";
import { useRef } from "react";

import { useWorkFrom } from "~/api/run-code.mutations";
import { useWorkFromView } from "~/api/run-code.queries";
import { RunningCommandNote } from "~/components/app-shell/running-command-note";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { formatCounted } from "~/lib/format";
import { notifyFailure } from "~/lib/notify";
import type { TitledRun } from "~/lib/played-run";

type WorkFromDialogProps = {
  taskId: string;
  run: TitledRun;
  code: RunCodeAt | null;
  counts: RunCodeCounts | null;
  there: string | null;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
};

const FILE = { one: "file", other: "files" };

function comingBackOf(counts: RunCodeCounts | null): string | null {
  if (counts === null) return "the documents and the files not committed";
  const { documents, uncommitted } = counts;
  const parts = [
    documents === 0 ? null : "the documents",
    uncommitted === 0
      ? null
      : `the ${formatCounted(uncommitted, FILE)} not committed`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" and ");
}

function BranchNote({ own, view }: { own: string; view: WorkFromView | null }) {
  const branch = <span className="wrap-anywhere">{own}</span>;
  if (view?.created !== true) {
    return (
      <p className="text-muted-foreground">
        If {branch} got other commits since, it is left alone and the code goes
        on a new branch.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground">
      {branch} is left alone, because it got other commits since or is in use
      elsewhere. The code goes on a new branch,{" "}
      <span className="font-mono wrap-anywhere text-foreground">
        {view.branch}
      </span>
      .
    </p>
  );
}

export function WorkFromDialog({
  taskId,
  run: { runId, beforeRestart, title },
  code,
  counts,
  there,
  returnFocusTo,
  onClose,
}: WorkFromDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const asked = { taskId, runId, beforeRestart };
  const { data: view } = useWorkFromView(asked);
  const workFrom = useWorkFrom();
  const starting = workFrom.isPending;
  const blocked = view?.blocked ?? null;
  const own = code?.branch ?? null;
  const back = comingBackOf(counts);
  const confirm = (): void => {
    workFrom.mutate(asked, {
      onSuccess: ({ branch }) => {
        if (branch === null) {
          notifyFailure(null, "RUN_CODE.NOT_WORKED_FROM");
        }
        onClose();
      },
      onError: (error) => {
        notifyFailure(error, "RUN_CODE.NOT_WORKED_FROM");
      },
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !starting) onClose();
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        returnFocusTo={returnFocusTo}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">Work from {title}?</DialogTitle>
          <DialogDescription scale="dialog">
            The worktree goes back to{" "}
            {own === null ? (
              "its code"
            ) : (
              <span className="font-mono wrap-anywhere">{own}</span>
            )}
            {back !== null && `, with ${back} of ${title}`}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-muted-foreground">
                {there ?? "The run in the worktree"} is kept as it is now, your
                own changes included. You can come back to it from this list.
              </p>
              {own !== null && <BranchNote own={own} view={view} />}
            </div>
            {blocked === null ? (
              <RunningCommandNote taskId={taskId} />
            ) : (
              <p role="status" className="text-warning">
                {blocked}
              </p>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button
            size="sm"
            disabled={blocked !== null}
            aria-disabled={starting ? true : undefined}
            onClick={() => {
              if (!starting) confirm();
            }}
          >
            Work from {title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
