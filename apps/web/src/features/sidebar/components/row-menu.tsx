import type { Task } from "@repo/sdk";
import { FolderInput } from "lucide-react";
import { Fragment, useLayoutEffect, useRef } from "react";

import { FlowEntryItems } from "~/components/flow-entry-items";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { pressesRowShortcut } from "~/features/sidebar/lib/row-shortcut";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";
import type { MoveTarget } from "~/hooks/use-move-to-organisation";
import type { RunRowAction } from "~/hooks/use-row-actions";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";
import { hostPlatform } from "~/lib/host";
import { rowActionIcon } from "~/lib/row-action-icons";
import type { RowAction, RowTarget } from "~/lib/row-actions";
import { shortcutText } from "~/lib/shortcut-keys";

type RowMenuProps = {
  menu: RowMenuPoint | null;
  target: RowTarget | null;
  actions: readonly RowAction[];
  onRun: RunRowAction<unknown>;
  onClose: () => void;
  moveTargets: readonly MoveTarget[];
  onMoveToOrganisation: (task: Task, target: MoveTarget) => void;
  flowEntries: readonly FlowEntry[];
  onFlowEntry: (id: FlowEntryId) => void;
};

function endsTheMenu(action: RowAction): boolean {
  return action.id === "archive" || action.id === "put-down";
}

function MoveItems({
  targets,
  onMove,
}: {
  targets: readonly MoveTarget[];
  onMove: (target: MoveTarget) => void;
}) {
  const [only] = targets;
  if (only === undefined) {
    return null;
  }
  if (targets.length === 1) {
    return (
      <ContextMenuItem
        onSelect={() => {
          onMove(only);
        }}
      >
        <FolderInput aria-hidden="true" />
        Move to {only.name}
      </ContextMenuItem>
    );
  }
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <FolderInput aria-hidden="true" />
        Move to organization
      </ContextMenuSubTrigger>
      <ContextMenuSubContent>
        {targets.map((each) => (
          <ContextMenuItem
            key={each.orgId}
            onSelect={() => {
              onMove(each);
            }}
          >
            {each.name}
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

export function RowMenu({
  menu,
  target,
  actions,
  onRun,
  onClose,
  moveTargets,
  onMoveToOrganisation,
  flowEntries,
  onFlowEntry,
}: RowMenuProps) {
  const trigger = useRef<HTMLSpanElement>(null);
  const renaming = useRef(false);

  const moves =
    target?.kind === "task" ? (
      <MoveItems
        targets={moveTargets}
        onMove={(each) => {
          onMoveToOrganisation(target.task, each);
        }}
      />
    ) : null;
  const flowItems =
    target === null || flowEntries.length === 0 ? null : (
      <>
        <ContextMenuSeparator />
        <FlowEntryItems
          menu="context"
          entries={flowEntries}
          onRun={onFlowEntry}
        />
      </>
    );
  const movesBefore = actions.findIndex(endsTheMenu);

  const run = (action: RowAction): boolean => {
    if (target === null) return false;
    const ran = onRun(target, action.id);
    renaming.current = ran.kind === "renamed";
    return ran.kind !== "refused";
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const pressed = actions.find(
      (action) =>
        action.shortcut !== null && pressesRowShortcut(event, action.shortcut),
    );
    if (pressed === undefined) return;
    event.preventDefault();
    if (run(pressed)) onClose();
  };

  useLayoutEffect(() => {
    if (menu === null) return;
    trigger.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: menu.x,
        clientY: menu.y,
      }),
    );
  }, [menu]);

  return (
    <ContextMenu
      modal={false}
      open={menu !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ContextMenuTrigger asChild>
        <span ref={trigger} hidden />
      </ContextMenuTrigger>
      <ContextMenuContent
        side="bottom"
        align="start"
        sideOffset={4}
        size="compact"
        className="w-auto min-w-52"
        onKeyDown={onKeyDown}
        onCloseAutoFocus={(event) => {
          if (!renaming.current) return;
          renaming.current = false;
          event.preventDefault();
        }}
      >
        {target !== null &&
          actions.map((action, index) => {
            const Icon = rowActionIcon(action, null);
            return (
              <Fragment key={action.id}>
                {index === movesBefore && moves}
                {index === movesBefore && flowItems}
                {endsTheMenu(action) && <ContextMenuSeparator />}
                <ContextMenuItem
                  disabled={action.disabled}
                  onSelect={() => {
                    run(action);
                  }}
                >
                  <Icon aria-hidden="true" />
                  {action.label}
                  {action.shortcut === null || hostPlatform === null ? null : (
                    <ContextMenuShortcut>
                      {shortcutText(action.shortcut, hostPlatform)}
                    </ContextMenuShortcut>
                  )}
                </ContextMenuItem>
              </Fragment>
            );
          })}
        {movesBefore === -1 && moves}
        {movesBefore === -1 && flowItems}
      </ContextMenuContent>
    </ContextMenu>
  );
}
