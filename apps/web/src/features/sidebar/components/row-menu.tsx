import { Fragment, useLayoutEffect, useRef } from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { pressesRowShortcut } from "~/features/sidebar/lib/row-shortcut";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";
import type { RunRowAction } from "~/hooks/use-row-actions";
import { hostPlatform } from "~/lib/host";
import { rowActionIcon } from "~/lib/row-action-icons";
import type { RowAction, RowTarget } from "~/lib/row-actions";
import { shortcutKeys } from "~/lib/shortcut-keys";

type RowMenuProps = {
  menu: RowMenuPoint | null;
  target: RowTarget | null;
  actions: readonly RowAction[];
  onRun: RunRowAction<unknown>;
  onClose: () => void;
};

export function RowMenu({
  menu,
  target,
  actions,
  onRun,
  onClose,
}: RowMenuProps) {
  const trigger = useRef<HTMLSpanElement>(null);
  const renaming = useRef(false);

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
        className="w-52"
        onKeyDown={onKeyDown}
        onCloseAutoFocus={(event) => {
          if (!renaming.current) return;
          renaming.current = false;
          event.preventDefault();
        }}
      >
        {target !== null &&
          actions.map((action) => {
            const Icon = rowActionIcon(action, null);
            return (
              <Fragment key={action.id}>
                {(action.id === "archive" || action.id === "put-down") && (
                  <ContextMenuSeparator />
                )}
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
                      {shortcutKeys(action.shortcut, hostPlatform).join("")}
                    </ContextMenuShortcut>
                  )}
                </ContextMenuItem>
              </Fragment>
            );
          })}
      </ContextMenuContent>
    </ContextMenu>
  );
}
