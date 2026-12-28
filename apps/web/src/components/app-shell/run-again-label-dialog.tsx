import type { RunAgainView } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { LabelChips } from "~/components/label-chips";
import { OwnTaskDialog } from "~/components/own-task-dialog";
import { againLabelsOf, newTaskNoteOf } from "~/lib/run-again";

const NAMES = new Intl.ListFormat("en");

const SHORT_VALUE = 24;

type RunAgainLabelDialogProps = {
  view: RunAgainView;
  keeps: boolean;
  onClose: () => void;
  onRunAgain: () => void;
  onNewTask: () => void;
};

export function RunAgainLabelDialog({
  view,
  keeps,
  onClose,
  onRunAgain,
  onNewTask,
}: RunAgainLabelDialogProps) {
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const { changes, ownTask } = againLabelsOf(view);
  const token = `/${view.flowName}`;
  const note = newTaskNoteOf(view, keeps);
  if (ownTask) {
    return (
      <OwnTaskDialog
        token={token}
        others={changes}
        note={note}
        onClose={onClose}
        onConfirm={onNewTask}
      />
    );
  }
  return (
    <ConfirmDialog
      title={`Run ${token} again with this task's ${NAMES.format(changes.map(({ to }) => to.key))}?`}
      description="A task has one value for a label, and it changed since the run."
      confirmLabel={runLabelOf(changes.map(({ from }) => from))}
      variant="default"
      other={{ label: "Start in a new task", onPick: onNewTask }}
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onRunAgain}
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-body">
          <span>The run was for</span>
          <LabelChips labels={changes.map(({ to }) => to)} />
          <span>This task now has</span>
          <LabelChips labels={changes.map(({ from }) => from)} />
        </div>
        {keeps || note !== null ? (
          <p className="text-note-muted">
            {[
              keeps
                ? `The steps it keeps were done for ${NAMES.format(changes.map(({ to }) => to.value ?? to.key))}.`
                : null,
              note,
            ]
              .filter((text) => text !== null)
              .join(" ")}
          </p>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}

function runLabelOf([label, ...more]: readonly Label[]): string {
  const value = label?.value ?? null;
  return value === null || more.length > 0 || value.length > SHORT_VALUE
    ? "Run again"
    : `Run again with ${value}`;
}
