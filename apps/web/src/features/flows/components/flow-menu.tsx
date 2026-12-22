import type { FlowSummary } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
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

type MenuFlow = Pick<FlowSummary, "id" | "token" | "launchable">;

export const OPEN_IN_EDITOR = "Open in editor";

export function newTaskWith(token: string): string {
  return `New task with ${token}`;
}

export function FlowMenu({ flow }: { flow: MenuFlow }) {
  const editor = useOpenFlowInEditor();
  if (editor === null && !flow.launchable) {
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
        {flow.launchable && (
          <DropdownMenuItem asChild>
            <Link to="/new-task" search={{ flow: flow.id }}>
              {newTaskWith(flow.token)}
            </Link>
          </DropdownMenuItem>
        )}
        {editor !== null && (
          <DropdownMenuItem
            onSelect={() => {
              editor.open(flow.id);
            }}
          >
            {OPEN_IN_EDITOR}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
