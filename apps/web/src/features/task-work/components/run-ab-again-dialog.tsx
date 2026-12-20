import type { AbAgain, AbAgainView, LaunchFrom } from "@repo/sdk";
import { useRef, useState } from "react";

import { useRunAgainView } from "~/api/flow.queries";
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
import {
  AgainRunFrom,
  WORKTREE_STAYS,
} from "~/features/task-work/components/run-again-dialog";
import { VariantTable } from "~/features/task-work/components/variant-table";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import {
  abSummaryOf,
  checkedVariantsOf,
  launchLabelOf,
  launchRefusalOf,
  newVariantOf,
  runNumberLabel,
  type VariantRow,
  variantColumnsOf,
  variantRowsOf,
} from "~/lib/run-again";

type RunAbAgainDialogProps = {
  runId: string;
  flowName: string;
  earlier: number;
  starting: boolean;
  onStart: (from: LaunchFrom, ab: AbAgain) => void;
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
  const [from, setFrom] = useState<LaunchFrom>("base");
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
        className="sm:max-w-160"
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
          <DialogBody>
            <p className="text-muted-foreground">
              {view === null
                ? `Reading ${runNumberLabel(earlier)}…`
                : (launchRefusalOf(view) ??
                  messageOf("FLOW.RUN_AGAIN_NO_VARIANTS").text)}
            </p>
          </DialogBody>
        ) : (
          <AbForm
            key={ab.stepId}
            ab={ab}
            earlier={earlier}
            from={from}
            flowId={view.flowId}
            sameCommit={view.commitBefore === view.commitAfter}
            refused={launchRefusalOf(view)}
            starting={starting}
            cancel={cancel}
            onFrom={setFrom}
            onStart={(chosen) => {
              onStart(from, chosen);
            }}
          />
        )}
        {ab === null ? (
          <DialogFooter className="mt-0">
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
  from,
  flowId,
  sameCommit,
  refused,
  starting,
  cancel,
  onFrom,
  onStart,
}: {
  ab: AbAgainView;
  earlier: number;
  from: LaunchFrom;
  flowId: string;
  sameCommit: boolean;
  refused: string | null;
  starting: boolean;
  cancel: React.RefObject<HTMLButtonElement | null>;
  onFrom: (from: LaunchFrom) => void;
  onStart: (ab: AbAgain) => void;
}) {
  const [goal, setGoal] = useState(ab.goal);
  const [start, setStart] = useState(ab.stepId);
  const [rows, setRows] = useState<VariantRow[]>(() => variantRowsOf(ab));
  const columns = variantColumnsOf(ab.variants);
  const checked = rows.filter((row) => row.checked).length;
  const offered = checked > 0 && refused === null;
  const toggle = (at: number): void => {
    setRows((all) =>
      all.map((row, index) =>
        index === at ? { ...row, checked: !row.checked } : row,
      ),
    );
  };
  return (
    <>
      <DialogBody>
        <div className="flex flex-col gap-4">
          <AgainRunFrom flowId={flowId} from={from} onChange={onFrom} />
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
            columns={columns}
            rows={rows}
            earlier={earlier}
            input={ab.input}
            onToggle={toggle}
            onAdd={(cells) => {
              setRows((all) => [
                ...all,
                {
                  value: newVariantOf(columns, cells),
                  label: Object.values(cells).join(" "),
                  ran: false,
                  checked: true,
                },
              ]);
            }}
          />
          <p role="status" className="text-muted-foreground">
            {abSummaryOf({
              rows,
              earlier,
              stepId: ab.stepId,
              sameCommit,
              sameGoal: goal.trim() === ab.goal.trim(),
            })}
          </p>
          <p className="text-muted-foreground">{WORKTREE_STAYS}</p>
          {refused === null ? null : (
            <p role="status" className="text-warning">
              {refused}
            </p>
          )}
        </div>
      </DialogBody>
      <DialogFooter className="mt-0">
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
                variants: checkedVariantsOf(rows),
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
