import { Archive, Copy, Ellipsis, Pencil } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

type TaskMenuProps = {
  branch: string | null;
  canArchive: boolean;
  onRename: (() => void) | null;
  onCopyBranch: (branch: string) => void;
  onArchive: () => void;
};

export function TaskMenu({
  branch,
  canArchive,
  onRename,
  onCopyBranch,
  onArchive,
}: TaskMenuProps) {
  const renaming = useRef(false);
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
      <DropdownMenuContent
        align="end"
        className="w-48"
        onCloseAutoFocus={(event) => {
          if (renaming.current) {
            renaming.current = false;
            event.preventDefault();
          }
        }}
      >
        {onRename !== null && (
          <DropdownMenuItem
            onSelect={() => {
              renaming.current = true;
              onRename();
            }}
          >
            <Pencil aria-hidden="true" />
            Rename
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={branch === null}
          onSelect={() => {
            if (branch !== null) onCopyBranch(branch);
          }}
        >
          <Copy aria-hidden="true" />
          Copy branch name
        </DropdownMenuItem>
        {canArchive && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onArchive}>
              <Archive aria-hidden="true" />
              Archive
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
