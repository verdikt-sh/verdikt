import { FilePlusCorner } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

export function AddToDocumentsButton({ onAdd }: { onAdd: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="sm"
          aria-label="Add to artifacts"
          onClick={onAdd}
        >
          <FilePlusCorner aria-hidden="true" />
          <span className="hidden @min-[480px]:inline">Add to artifacts</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>Add to artifacts</TooltipContent>
    </Tooltip>
  );
}
