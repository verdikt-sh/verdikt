import type {
  AbAgain,
  AbAgainView,
  LaunchFrom,
  RunAgainFrom,
  RunAgainView,
} from "@repo/sdk";
import { useRef, useState } from "react";

import { useRunAgainView } from "~/api/flow.queries";
import { RunAgainCodeNote } from "~/components/app-shell/run-again-code";
import {
  AgainCommandNote,
  AgainComparedWith,
} from "~/components/app-shell/run-again-dialog";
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
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { VariantTable } from "~/components/variant-table";
import { useVariantRows } from "~/hooks/use-variant-rows";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import {
  abSummaryOf,
  checkedVariantsOf,
  launchLabelOf,
  launchRefusalOf,
  runNumberLabel,
  startsOf,
  variantRowsOf,
} from "~/lib/run-again";

type ChosenAb = { from: RunAgainFrom; ab: AbAgain };

type RunAbAgainDialogProps = {
  runId: string;
  flowName: string;
  earlier: number;
  starting: boolean;
  onStart: (view: RunAgainView, chosen: ChosenAb) => void;
  onClose: () => void;
};

export function RunAbAgainDialog({
  runId,
  flowName,
  earlier,
  starting,
  onStart,
  onClose,
}: RunAbAgainDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const [from, setFrom] = useState<RunAgainFrom | null>(null);
  const { view } = useRunAgainView(runId, from);
  const ab = view?.ab ?? null;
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
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-160"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            Run another A/B of /{flowName}
          </DialogTitle>
          <DialogDescription scale="dialog">
            A new run on the same goal. It starts from the results of run{" "}
            {formatCount(earlier)}, and only the checked variants run. Run{" "}
            {formatCount(earlier)} stays as it is.
          </DialogDescription>
        </DialogHeader>
        {view === null || ab === null ? (
          <DialogBody className="min-h-0 overflow-y-auto">
            <p className="text-muted-foreground">
              {view === null
                ? `Reading ${runNumberLabel(earlier)}…`
                : (launchRefusalOf(view) ??
                  messageOf("FLOW.RUN_AGAIN_NO_VARIANTS").text)}
            </p>
          </DialogBody>
        ) : (
          <AbForm
            key={JSON.stringify([ab.stepId, ab.starts, ab.variants])}
            ab={ab}
            earlier={earlier}
            view={view}
            from={from}
            sameCommit={view.commitBefore === view.commitAfter}
            refused={launchRefusalOf(view)}
            starting={starting}
            cancel={cancel}
            onFrom={setFrom}
            onStart={(chosen) => {
              onStart(view, { from: from ?? view.from, ab: chosen });
            }}
          />
        )}
        {ab === null ? (
          <DialogFooter>
            <DialogClose asChild>
              <Button ref={cancel} variant="ghost" size="sm">
                Cancel
              </Button>
            </DialogClose>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AbForm({
  ab,
  earlier,
  view,
  from,
  sameCommit,
  refused,
  starting,
  cancel,
  onFrom,
  onStart,
}: {
  ab: AbAgainView;
  earlier: number;
  view: RunAgainView;
  from: RunAgainFrom | null;
  sameCommit: boolean;
  refused: string | null;
  starting: boolean;
  cancel: React.RefObject<HTMLButtonElement | null>;
  onFrom: (from: LaunchFrom) => void;
  onStart: (ab: AbAgain) => void;
}) {
  const [goal, setGoal] = useState(ab.goal);
  const [start, setStart] = useState(
    ab.starts.includes(ab.stepId) ? ab.stepId : (ab.starts.at(-1) ?? ab.stepId),
  );
  const { launched, table } = useVariantRows({
    start: () => variantRowsOf(ab),
    budget: null,
  });
  const checked = launched.filter((row) => row.checked).length;
  const offered = checked > 0 && startsOf(view, refused);
  const codeStart =
    view.code?.checkpoints.includes(start) === true ? "before" : "now";
  return (
    <>
      <DialogBody className="min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-4">
          <AgainComparedWith view={view} from={from} onChange={onFrom} />
          {ab.goal === "" ? null : (
            <Field>
              <FieldLabel htmlFor="ab-again-goal">Goal</FieldLabel>
              <Input
                id="ab-again-goal"
                value={goal}
                onChange={(event) => {
                  setGoal(event.target.value);
                }}
              />
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-note-muted">Start from</span>
            <Select value={start} onValueChange={setStart}>
              <SelectTrigger aria-label="Start from" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ab.starts.map((stepId) => (
                  <SelectItem key={stepId} value={stepId}>
                    {stepId}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-note-muted">
              {keptNoteOf({ starts: ab.starts, start, earlier })}
            </span>
          </div>
          <VariantTable
            {...table}
            heading={null}
            note={
              <>
                <span className="font-mono">{ab.input}</span> · one session
                each, one after the other
              </>
            }
            earlier={earlier}
          />
          <p role="status" className="text-muted-foreground">
            {abSummaryOf({
              rows: launched,
              earlier,
              stepId: ab.stepId,
              sameCommit,
              sameGoal: goal.trim() === ab.goal.trim(),
            })}
          </p>
          <RunAgainCodeNote
            code={view.code}
            start={codeStart}
            after={ab.starts[ab.starts.indexOf(start) - 1] ?? null}
            earlier={earlier}
          />
          <AgainCommandNote view={view} start={codeStart} />
          {refused === null ? null : (
            <p role="status" className="text-warning">
              {refused}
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
              onStart({
                from: start,
                goal: goal.trim() === ab.goal.trim() ? ab.goal : goal,
                variants: checkedVariantsOf(launched),
              });
            }
          }}
        >
          {launchLabelOf(checked)}
        </Button>
      </DialogFooter>
    </>
  );
}

function keptNoteOf({
  starts,
  start,
  earlier,
}: {
  starts: readonly string[];
  start: string;
  earlier: number;
}): string {
  const kept = starts.slice(0, starts.indexOf(start));
  if (kept.length === 0) return "";
  return `${kept.join(", ")} ${kept.length === 1 ? "keeps its" : "keep their"} ${runNumberLabel(earlier)} result`;
}
