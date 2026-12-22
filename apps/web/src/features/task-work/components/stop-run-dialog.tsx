import type { FlowRun } from "@repo/sdk";
import { useRef, useState } from "react";

import { useStopRun } from "~/api/flow.mutations";
import { useTaskRuns } from "~/api/flow.queries";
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
import { hasLaneWorktrees, LANES_LOST } from "~/lib/lanes";
import { notifyFailure } from "~/lib/notify";

export function StopRunDialog({
  taskId,
  flow,
  onClose,
}: {
  taskId: string;
  flow: FlowRun;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const stop = useStopRun();
  const topId = flow.parent?.runId ?? flow.runId;
  const run = useTaskRuns([taskId]).find(({ runId }) => runId === topId);
  const confirm = (): void => {
    void stop.mutateAsync({ runId: flow.runId }).then(
      ({ handled }) => {
        if (!handled) {
          notifyFailure(null, "FLOW.RUN_NOT_STOPPED");
        }
        onClose();
      },
      (error: unknown) => {
        notifyFailure(error, "FLOW.RUN_NOT_STOPPED");
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !stop.isPending) {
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
          <DialogTitle scale="dialog">{`Stop /${flow.flowName}?`}</DialogTitle>
          <DialogDescription scale="dialog">
            The run ends as canceled: no later step starts, and the session or
            script that runs is stopped. Steps that ended keep their results.
            {run !== undefined && hasLaneWorktrees(run) && (
              <>
                {" "}
                <span className="text-destructive">{LANES_LOST}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-0">
          <DialogClose asChild>
            <Button ref={cancel} variant="ghost" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            size="sm"
            aria-disabled={stop.isPending ? true : undefined}
            onClick={() => {
              if (!stop.isPending) {
                confirm();
              }
            }}
          >
            Stop flow
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
