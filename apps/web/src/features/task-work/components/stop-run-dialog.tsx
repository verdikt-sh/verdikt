import type { FlowRun } from "@repo/sdk";
import { useRef, useState } from "react";

import { useStopRun } from "~/api/flow.mutations";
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
import { notifyFailure } from "~/lib/notify";

export function StopRunDialog({
  flow,
  onClose,
}: {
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
            The run ends as canceled: no later step starts, and a script that
            runs is stopped. Steps that ended keep their results.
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
