import type { CostTarget } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { useLocation } from "@tanstack/react-router";
import { ArrowUpRight, ListFilter, Pencil, Tag, Trash2 } from "lucide-react";
import { type ReactNode, type RefObject, useRef } from "react";

import { useTaskLabels } from "~/api/label.queries";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { CostTargetLink } from "~/features/insights/components/costs/cost-target-link";
import type { CostRowLine } from "~/features/insights/lib/cost-rows";
import {
  isDateDimension,
  labelKeyOf,
} from "~/features/insights/lib/dimensions";
import { useLabelDialogActions } from "~/hooks/use-label-dialog";

export type LabelNaming = { orgId: string | null };

type CostRowMenuProps = {
  line: CostRowLine;
  names: LabelNaming | null;
  onOnly: () => void;
  onRenamed: (to: Label) => void;
  children: ReactNode;
};

function nameIn(row: RefObject<HTMLTableRowElement | null>) {
  return row.current?.querySelector<HTMLElement>("[data-cost-row]") ?? null;
}

function labelOf(
  by: CostRowLine["by"],
  { key: value, name }: CostRowLine["row"],
): Label | null {
  const key = labelKeyOf(by);
  return key === null || value === null
    ? null
    : { key, value: value === "" ? null : name };
}

export function CostRowMenu({
  line: { by, row },
  names,
  onOnly,
  onRenamed,
  children,
}: CostRowMenuProps) {
  const trigger = useRef<HTMLTableRowElement>(null);
  const label = labelOf(by, row);
  if (isDateDimension(by) || by === "work") {
    return children;
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger ref={trigger} asChild>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-52"
        size="compact"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (document.activeElement === document.body) {
            nameIn(trigger)?.focus();
          }
        }}
      >
        {by === "task" && row.target !== null && (
          <TaskItems target={row.target} openerOf={() => nameIn(trigger)} />
        )}
        <ContextMenuItem onSelect={onOnly}>
          <ListFilter aria-hidden="true" />
          Show only this
        </ContextMenuItem>
        {label !== null && names !== null && (
          <LabelItems
            label={label}
            orgId={names.orgId}
            openerOf={() => nameIn(trigger)}
            onRenamed={onRenamed}
          />
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function TaskItems({
  target,
  openerOf,
}: {
  target: CostTarget;
  openerOf: () => HTMLElement | null;
}) {
  const { taskId } = target;
  const page = useLocation({ select: ({ pathname }) => pathname });
  const isEditable = useTaskLabels(taskId)?.editable === true;
  const { open } = useLabelDialogActions();
  return (
    <>
      {target.opens !== null && (
        <ContextMenuItem asChild>
          <CostTargetLink place={target}>
            <ArrowUpRight aria-hidden="true" />
            Open task
          </CostTargetLink>
        </ContextMenuItem>
      )}
      {isEditable && (
        <ContextMenuItem
          onSelect={() => {
            open({ kind: "task", taskId, page }, openerOf());
          }}
        >
          <Tag aria-hidden="true" />
          Add a label
        </ContextMenuItem>
      )}
      {(target.opens !== null || isEditable) && <ContextMenuSeparator />}
    </>
  );
}

function LabelItems({
  label,
  orgId,
  openerOf,
  onRenamed,
}: {
  label: Label;
  orgId: string | null;
  openerOf: () => HTMLElement | null;
  onRenamed: (to: Label) => void;
}) {
  const { open } = useLabelDialogActions();
  const ask = { taskId: null, orgId, label };
  return (
    <>
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() => {
          open({ ...ask, kind: "rename", onRenamed }, openerOf());
        }}
      >
        <Pencil aria-hidden="true" />
        Rename…
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => {
          open({ ...ask, kind: "hide" }, openerOf());
        }}
      >
        <Trash2 aria-hidden="true" />
        Remove everywhere…
      </ContextMenuItem>
    </>
  );
}
