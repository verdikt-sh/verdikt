import { Ellipsis } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";

export const OPEN_IN_EDITOR = "Open in editor";

export function FlowMenu({ id }: { id: string }) {
  const editor = useOpenFlowInEditor();
  if (editor === null) {
    return null;
  }
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label="More actions"
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>More actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem
          onSelect={() => {
            editor.open(id);
          }}
        >
          {OPEN_IN_EDITOR}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
