import type {
  LaunchFrom,
  RunAgainCode,
  RunAgainFrom,
  RunAgainView,
} from "@repo/sdk";
import { useRef, useState } from "react";

import { useFlow, useRunAgainView } from "~/api/flow.queries";
import { RunAgainCodeNote } from "~/components/app-shell/run-again-code";
import { RunningCommandNote } from "~/components/app-shell/running-command-note";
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
import { comparedVersionOf, newVersionOf } from "~/lib/flow-launch-from";
import { messageOf } from "~/lib/messages";
import {
  againNoteOf,
  launchRefusalOf,
  modifiedRefusalOf,
  runNumberLabel,
  startsOf,
} from "~/lib/run-again";

type RunAgainDialogProps = {
  runId: string;
  earlier: number;
  starting: boolean;
  onStart: (view: RunAgainView) => void;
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
  const { view } = useRunAgainView(runId, "worktree");
  const refusal =
    view === null ? null : (launchRefusalOf(view) ?? modifiedRefusalOf(view));
  const offered = view !== null && startsOf(view, refusal);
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
          <DialogDescription className="sr-only">
            What changed since {runNumberLabel(earlier)}, and the steps that run
            again
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-4">
            {view?.flowGone === true ? null : (
              <p className="text-note-muted">
                {view === null ? (
                  messageOf("FLOW.RUN_AGAIN_COMPARING").text
                ) : (
                  <>
                    New version read from{" "}
                    <span className="font-mono">{newVersionOf(view)}</span>
                  </>
                )}
              </p>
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
            {view === null || refusal !== null ? null : (
              <>
                <ModifiedCodeNote view={view} earlier={earlier} />
                <AgainCommandNote
                  view={view}
                  start={view.code?.start ?? null}
                />
              </>
            )}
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
            disabled={!offered}
            aria-disabled={starting ? true : undefined}
            onClick={() => {
              if (offered && !starting) {
                onStart(view);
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

function ModifiedCodeNote({
  view: { code, rows },
  earlier,
}: {
  view: RunAgainView;
  earlier: number;
}) {
  return (
    <RunAgainCodeNote
      code={code}
      start={code?.start ?? "stays"}
      after={rows.findLast(({ kept }) => kept)?.stepId ?? null}
      earlier={earlier}
    >
      {" "}
      The modified flow comes along, not committed.
    </RunAgainCodeNote>
  );
}

export function AgainCommandNote({
  view: { code, taskId },
  start,
}: {
  view: RunAgainView;
  start: RunAgainCode["start"] | null;
}) {
  const goesBack = start === "before" || start === "left";
  return code?.blocked === null && goesBack ? (
    <RunningCommandNote taskId={taskId} />
  ) : null;
}

export function AgainComparedWith({
  view,
  from,
  onChange,
}: {
  view: RunAgainView;
  from: RunAgainFrom | null;
  onChange: (from: LaunchFrom) => void;
}) {
  const start = { startRef: null, taskId: view.taskId };
  const { flow } = useFlow(view.flowId, { start });
  const compared = from ?? view.from;
  if (view.flowGone) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-note-muted">
        Compared with{" "}
        <span className="font-mono">{comparedVersionOf(view)}</span>
      </p>
      {flow === null || compared === "worktree" ? null : (
        <RunFrom
          flow={flow}
          from={compared}
          start={start}
          onChange={onChange}
        />
      )}
    </div>
  );
}
