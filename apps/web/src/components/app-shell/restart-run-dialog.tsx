import type { FlowRun } from "@repo/sdk";
import { useRef, useState } from "react";

import { useRestartCode } from "~/api/run-code.queries";
import { RestartCodeNote } from "~/components/app-shell/restart-code-note";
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
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Textarea } from "~/components/ui/textarea";
import { formatCount } from "~/lib/format";
import { MODIFIED_AGAIN_LABEL } from "~/lib/run-again";
import { restartOffered, restartPlan, stepName } from "~/lib/run-control";

type RestartRunDialogProps = {
  taskId: string;
  flow: FlowRun;
  index: number;
  restarting: boolean;
  onRestart: (args: string | null) => void;
  onClose: () => void;
};

const FOOTNOTE = `Scripts run for real again. Changes made since to the flow or its skills are not used: for those, pick “${MODIFIED_AGAIN_LABEL}” once the run is over.`;

export function RestartRunDialog({
  taskId,
  flow,
  index,
  restarting,
  onRestart,
  onClose,
}: RestartRunDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const code = useRestartCode({ runId: flow.runId, index });
  const plan = restartPlan(flow, index);
  const [input, setInput] = useState(plan?.input ?? "");
  if (plan === null) {
    return null;
  }
  const offered = restartOffered(flow) && (code.data?.blocked ?? null) === null;
  const confirm = (): void => {
    onRestart(plan.input === null || input === plan.input ? null : input);
  };
  const name =
    flow.steps[index] === undefined ? "" : stepName(flow.steps[index]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !restarting) {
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
          <DialogTitle scale="dialog">{plan.title}</DialogTitle>
          <DialogDescription scale="dialog">{plan.summary}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <ol aria-label="Steps that run again" className="flex flex-col">
              {plan.replayed.map(({ index: at, step, note }) => (
                <li
                  key={at}
                  className="flex items-baseline gap-2 border-b py-1.5 last:border-b-0"
                >
                  <span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">
                    {formatCount(at + 1)}
                  </span>
                  <span className="font-mono">{stepName(step)}</span>
                  <span className="text-muted-foreground">{note}</span>
                </li>
              ))}
            </ol>
            {plan.input === null ? null : (
              <Field>
                <FieldLabel htmlFor="restart-input">Input of {name}</FieldLabel>
                <Textarea
                  id="restart-input"
                  text="code"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                  }}
                />
                <FieldDescription>
                  Optional · edit to try again with something else
                </FieldDescription>
              </Field>
            )}
            <RestartCodeNote
              taskId={taskId}
              code={code.data}
              loading={code.loading}
              failed={code.failed}
            />
            <p className="text-muted-foreground">{FOOTNOTE}</p>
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
            aria-disabled={restarting ? true : undefined}
            onClick={() => {
              if (offered && !restarting) {
                confirm();
              }
            }}
          >
            {plan.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
