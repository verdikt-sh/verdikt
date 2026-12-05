import { CircleDot } from "lucide-react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type MarkUnreadMenuProps = {
  children: React.ReactNode;
  mine: boolean;
  onMarkUnread: () => void;
};

function MarkUnreadItem({
  mine,
  onMarkUnread,
}: Pick<MarkUnreadMenuProps, "mine" | "onMarkUnread">) {
  const item = (
    <ContextMenuItem
      aria-disabled={mine || undefined}
      onSelect={(event) => {
        if (mine) {
          event.preventDefault();
          return;
        }
        onMarkUnread();
      }}
    >
      <CircleDot aria-hidden="true" />
      Mark as unread
    </ContextMenuItem>
  );
  if (!mine) return item;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{item}</TooltipTrigger>
      <TooltipContent side="right">
        Your own comments are never unread
      </TooltipContent>
    </Tooltip>
  );
}

export function MarkUnreadMenu({
  children,
  mine,
  onMarkUnread,
}: MarkUnreadMenuProps) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <MarkUnreadItem mine={mine} onMarkUnread={onMarkUnread} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
