import { MessageSquare } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UnreadDot } from "~/components/unread-dot";
import { formatCount } from "~/lib/count";
import { openCommentsLabel } from "~/lib/unread-label";

export function OpenCommentCount({
  count,
  unread = 0,
}: {
  count: number;
  unread?: number;
}) {
  if (count <= 0 && unread <= 0) {
    return null;
  }
  const label = openCommentsLabel({ open: count, unread });
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={label}
          data-unread={unread > 0 || undefined}
          className="flex shrink-0 items-center gap-1 text-detail-muted tabular-nums data-unread:text-brand"
        >
          {unread > 0 && <UnreadDot />}
          <MessageSquare aria-hidden="true" className="size-3" />
          {formatCount(count)}
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
