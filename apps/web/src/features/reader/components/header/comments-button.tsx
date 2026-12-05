import { ChevronDown, MessageSquare } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UnreadDot } from "~/components/unread-dot";
import { formatCount } from "~/lib/count";

type CommentsButtonProps = {
  count: number;
  unread: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onHost: (host: HTMLElement | null) => void;
};

function keepFocus(event: Event): void {
  event.preventDefault();
}

function commentsLabel(count: number, unread: number): string {
  const opened = `Comments, ${formatCount(count)} open`;
  return unread > 0 ? `${opened} · ${formatCount(unread)} unread` : opened;
}

export function CommentsButton({
  count,
  unread,
  open,
  onOpenChange,
  onHost,
}: CommentsButtonProps) {
  const label = commentsLabel(count, unread);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost-muted"
              size="sm"
              aria-label={label}
              className="app-no-drag ml-0.5"
            >
              {unread > 0 && <UnreadDot />}
              <MessageSquare aria-hidden="true" />
              {count > 0 ? count : null}
              <ChevronDown aria-hidden="true" className="-ml-0.5 size-3" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{unread > 0 ? label : "Comments"}</TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={onHost}
        size="comments"
        align="end"
        sideOffset={6}
        aria-label="Comments"
        data-comment-host=""
        onOpenAutoFocus={keepFocus}
        onCloseAutoFocus={keepFocus}
      />
    </Popover>
  );
}
