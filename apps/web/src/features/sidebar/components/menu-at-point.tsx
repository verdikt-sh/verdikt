import type { ComponentProps } from "react";
import { useLayoutEffect, useRef } from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import type { RowMenuPoint } from "~/features/sidebar/stores/sidebar";

type MenuAtPointProps = Pick<
  ComponentProps<typeof ContextMenuContent>,
  "children" | "onKeyDown" | "onCloseAutoFocus"
> & {
  point: RowMenuPoint | null;
  onClose: () => void;
};

export function MenuAtPoint({
  point,
  onClose,
  children,
  ...content
}: MenuAtPointProps) {
  const trigger = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (point === null) return;
    trigger.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: point.x,
        clientY: point.y,
      }),
    );
  }, [point]);

  return (
    <ContextMenu
      modal={false}
      open={point !== null}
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
        {...content}
      >
        {children}
      </ContextMenuContent>
    </ContextMenu>
  );
}
