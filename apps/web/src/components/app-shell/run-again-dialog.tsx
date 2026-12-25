import type { LaunchFrom, RunAgainView } from "@repo/sdk";
import { useRef, useState } from "react";

import { useFlow, useRunAgainView } from "~/api/flow.queries";
import { RunFrom } from "~/components/run-from";
import { Badge } from "~/components/ui/badge";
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
import { comparedVersionOf } from "~/lib/flow-launch-from";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import {
  againNoteOf,
  againSummaryOf,
  launchRefusalOf,
  runNumberLabel,
} from "~/lib/run-again";

export const WORKTREE_STAYS =
  "The worktree stays as it is, and kept steps are not redone. A script you changed in this task keeps your change.";

type RunAgainDialogProps = {
  runId: string;
  earlier: number;
  starting: boolean;
  onStart: (from: LaunchFrom) => void;
  onClose: () => void;
};

export function RunAgainDialog({
  runId,
  earlier,
  starting,
  onStart,
  onClose,
}: RunAgainDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const [from, setFrom] = useState<LaunchFrom | null>(null);
  const { view } = useRunAgainView(runId, from);
  const refusal = startRefusalOf(view, earlier);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !starting) {
          onClose();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={cancel}
        returnFocusTo={opener}
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            Run again with the modified flow
          </DialogTitle>
          <DialogDescription scale="dialog">
            {view === null
              ? `Comparing the flow with ${runNumberLabel(earlier)}…`
              : againSummaryOf(view, earlier)}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-4">
            {view === null ? null : (
              <AgainComparedWith view={view} from={from} onChange={setFrom} />
            )}
            {view === null ? null : (
              <ol aria-label="Steps of run" className="flex flex-col">
                {view.rows.map(({ stepId, kept, reason }) => (
                  <li
                    key={stepId}
                    className="flex items-baseline gap-2 border-b py-1.5 last:border-b-0"
                  >
                    <span className="min-w-0 truncate font-mono">{stepId}</span>
                    <Badge
                      variant="change"
                      data-tone={kept ? "success" : "warning"}
                    >
                      {kept ? "kept" : "runs again"}
                    </Badge>
                    <span className="text-muted-foreground">
                      {againNoteOf(reason, earlier)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="text-muted-foreground">{WORKTREE_STAYS}</p>
            {refusal === null ? null : (
              <p role="status" className="text-warning">
                {refusal}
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
            disabled={view === null || refusal !== null}
            aria-disabled={starting ? true : undefined}
            onClick={() => {
              if (view !== null && refusal === null && !starting) {
                onStart(from ?? view.from);
              }
            }}
          >
            Start {runNumberLabel(view?.number ?? earlier + 1)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function startRefusalOf(
  view: RunAgainView | null,
  earlier: number,
): string | null {
  if (view === null) return null;
  const refusal = launchRefusalOf(view);
  if (refusal !== null) return refusal;
  if (!view.unchanged) return null;
  return view.rows.some(
    ({ reason }) => reason === "changed" || reason === "new",
  )
    ? messageOf("FLOW.RUN_AGAIN_NOT_REACHED", {
        run: `Run ${formatCount(earlier)}`,
      }).text
    : messageOf("FLOW.RUN_AGAIN_UNCHANGED", { run: runNumberLabel(earlier) })
        .text;
}

export function AgainComparedWith({
  view,
  from,
  onChange,
}: {
  view: RunAgainView;
  from: LaunchFrom | null;
  onChange: (from: LaunchFrom) => void;
}) {
  const start = { startRef: null, taskId: view.taskId };
  const { flow } = useFlow(view.flowId, { start });
  if (view.flowGone) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-note-muted">
        Compared with{" "}
        <span className="font-mono">{comparedVersionOf(view)}</span>
      </p>
      {flow === null ? null : (
        <RunFrom
          flow={flow}
          from={from ?? view.from}
          start={start}
          onChange={onChange}
        />
      )}
    </div>
  );
}
