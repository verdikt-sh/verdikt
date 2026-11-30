import { Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

function keepReplyFieldOpen(event: React.MouseEvent): void {
  event.preventDefault();
}

export function CopyForAgentAction({ onCopy }: { onCopy: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="xs"
          className="-ml-0.5"
          onMouseDown={keepReplyFieldOpen}
          onClick={onCopy}
        >
          <Copy aria-hidden="true" />
          Copy for agent
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Copy the quote and the comments, to paste into your agent&apos;s prompt
      </TooltipContent>
    </Tooltip>
  );
}
