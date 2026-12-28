import { type Label, labelText } from "@repo/sdk/label";
import { X } from "lucide-react";
import { useEffect } from "react";

import { useUsedLabels } from "~/api/label.queries";
import { AddLabelButton } from "~/components/app-shell/add-label-button";
import { LabelValues } from "~/components/app-shell/label-values";
import { FoundLaterChip, LabelChip } from "~/components/label-chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useFocusAfterRemoval } from "~/hooks/use-focus-after-removal";
import { useLabelDialogActions } from "~/hooks/use-label-dialog";
import {
  useNewTaskLabelActions,
  useNewTaskLabels,
} from "~/hooks/use-new-task-labels";
import { cn } from "~/lib/cn";
import type { Space } from "~/lib/in-space";
import {
  type FlowSetLabel,
  pickedBeside,
  type TakenKey,
} from "~/lib/new-task-labels";

const NONE_FROM_FLOW: readonly FlowSetLabel[] = [];

const NONE_TAKEN: readonly TakenKey[] = [];

function FlowSetChip({ label }: { label: FlowSetLabel }) {
  return label.by === null ? (
    <LabelChip
      label={label}
      readOnly
      title={`${labelText(label)}, set by this flow`}
    />
  ) : (
    <FoundLaterChip label={label.key} step={label.by} />
  );
}

function DraftLabelMenu({
  label: { key, value },
  space,
  onChoose,
  onOther,
  onRemove,
}: {
  label: Label;
  space: Space;
  onChoose: (value: string) => void;
  onOther: () => void;
  onRemove: () => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <LabelChip label={{ key, value }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={8}
        className="w-auto max-w-72 min-w-44"
      >
        {value !== null && (
          <LabelValues
            label={{ key, value }}
            space={space}
            onChoose={onChoose}
            onOther={onOther}
          />
        )}
        <DropdownMenuItem onSelect={onRemove}>
          <X aria-hidden="true" />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DraftLabels({
  draft,
  fromFlow = NONE_FROM_FLOW,
  taken = NONE_TAKEN,
}: {
  draft: string;
  fromFlow?: readonly FlowSetLabel[];
  taken?: readonly TakenKey[];
}) {
  const { open, offerDraft, leaveOut } = useLabelDialogActions();
  const { change } = useNewTaskLabelActions();
  const labels = pickedBeside(useNewTaskLabels(draft), taken);
  const space = useShownSpace().current;
  useUsedLabels(space);
  const { area, removing } = useFocusAfterRemoval(labels);
  const labelled = labels.length + fromFlow.length > 0;
  useEffect(() => offerDraft(draft), [draft, offerDraft]);
  useEffect(() => {
    leaveOut(taken);
  }, [leaveOut, taken]);
  return (
    <div
      ref={area}
      role="group"
      aria-label="Labels"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1.5",
        !labelled && "-ml-2.5",
      )}
    >
      {fromFlow.map((label) => (
        <FlowSetChip key={label.key} label={label} />
      ))}
      {labels.map((label, index) => (
        <span
          key={label.key}
          data-removable-chip={label.key}
          className="contents"
        >
          <DraftLabelMenu
            label={label}
            space={space}
            onChoose={(value) => {
              change(draft, { set: [{ key: label.key, value }], remove: [] });
            }}
            onOther={() => {
              open({
                kind: "draft",
                taskId: null,
                draft,
                typed: `${label.key}=`,
              });
            }}
            onRemove={() => {
              removing(index);
              change(draft, { set: [], remove: [label.key] });
            }}
          />
        </span>
      ))}
      <AddLabelButton
        short={labelled}
        onAdd={() => {
          open({ kind: "draft", taskId: null, draft });
        }}
      />
    </div>
  );
}
