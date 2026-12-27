import type { FoundLabel } from "@repo/sdk";
import { X } from "lucide-react";

import { useDismissFoundLabel, useSetLabels } from "~/api/label.mutations";
import type { TaskLabels } from "~/api/label.queries";
import { LabelChip } from "~/components/label-chip";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { notifySaveRefused } from "~/lib/notify";

const KEEP = "Keep the current label";

function focusLabel(line: HTMLElement, key: string): void {
  const details = line.closest("section");
  const chip = [
    ...(details?.querySelectorAll<HTMLElement>("[data-removable-chip]") ?? []),
  ].find((one) => one.dataset.removableChip === key);
  const buttons = details?.querySelectorAll<HTMLElement>(
    '[role="group"] button',
  );
  (chip?.querySelector("button") ?? [...(buttons ?? [])].at(-1))?.focus();
}

export function FoundLabels({ task }: { task: TaskLabels }) {
  return task.editable
    ? task.found.map((found) => (
        <FoundLine key={found.key} task={task} found={found} />
      ))
    : null;
}

function FoundLine({
  task: { taskId, space },
  found: { key, value, by },
}: {
  task: TaskLabels;
  found: FoundLabel;
}) {
  const setLabels = useSetLabels(space);
  const dismiss = useDismissFoundLabel(space);
  const refused = {
    onError: (error: Error) => {
      notifySaveRefused(error);
    },
  };
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-detail-muted">
      <span className="truncate">{by} found</span>
      <LabelChip label={{ key, value }} readOnly />
      <Button
        variant="ghost"
        size="xs"
        onClick={(event) => {
          focusLabel(event.currentTarget, key);
          setLabels.mutate(
            { taskId, set: [{ key, value }], remove: [] },
            refused,
          );
        }}
      >
        Change
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={KEEP}
            onClick={(event) => {
              focusLabel(event.currentTarget, key);
              dismiss.mutate({ taskId, key }, refused);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{KEEP}</TooltipContent>
      </Tooltip>
    </div>
  );
}
