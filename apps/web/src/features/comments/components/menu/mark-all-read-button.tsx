import { CheckCheck } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

export function MarkAllReadButton({
  onMarkAllRead,
}: {
  onMarkAllRead: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label="Mark all as read"
          onClick={onMarkAllRead}
        >
          <CheckCheck aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Mark all as read</TooltipContent>
    </Tooltip>
  );
}
