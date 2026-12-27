import type { Label } from "@repo/sdk/label";
import { useRef, useState } from "react";

import { LabelChip } from "~/components/label-chip";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";

const NAMES = new Intl.ListFormat("en");

type OtherLabelDialogProps = {
  current: readonly Label[];
  next: readonly Label[];
  onNewTask: () => void;
  onChange: () => void;
  onClose: () => void;
};

function Chips({ labels }: { labels: readonly Label[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {labels.map((label) => (
        <LabelChip key={label.key} label={label} readOnly />
      ))}
    </span>
  );
}

export function OtherLabelDialog({
  current,
  next,
  onNewTask,
  onChange,
  onClose,
}: OtherLabelDialogProps) {
  const first = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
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
        initialFocus={first}
        returnFocusTo={opener}
        className="sm:max-w-110"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            {next.length > 1
              ? "This flow sets other labels"
              : "This flow sets another label"}
          </DialogTitle>
          <DialogDescription scale="dialog" asChild>
            <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 pt-1">
              <span>This task has</span>
              <Chips labels={current} />
              <span>This flow sets</span>
              <Chips labels={next} />
              <p className="col-span-2 pt-1 wrap-anywhere">
                Changing it moves the whole cost of this task to{" "}
                {NAMES.format(next.map(({ value, key }) => value ?? key))}.
              </p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            className="sm:mr-auto"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button variant="outline" size="sm" onClick={onChange}>
            Change this task
          </Button>
          <Button ref={first} size="sm" onClick={onNewTask}>
            Start a new task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
