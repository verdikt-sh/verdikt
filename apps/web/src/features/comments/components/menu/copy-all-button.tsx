import { Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

export function CopyAllButton({ onCopyAll }: { onCopyAll: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="xs"
          className="ml-auto"
          onClick={onCopyAll}
        >
          <Copy aria-hidden="true" />
          Copy all for agent
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Copy every open thread, to paste into your agent&apos;s prompt
      </TooltipContent>
    </Tooltip>
  );
}
