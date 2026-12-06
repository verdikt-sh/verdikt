import { Archive, Copy, Ellipsis, FolderInput, Pencil } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { MoveTarget } from "~/hooks/use-move-to-organisation";

type TaskMenuProps = {
  branch: string | null;
  canArchive: boolean;
  onRename: (() => void) | null;
  onCopyBranch: (branch: string) => void;
  onArchive: () => void;
  moveTargets: readonly MoveTarget[];
  onMoveToOrganisation: (target: MoveTarget) => void;
};

function MoveItems({
  targets,
  onMove,
}: {
  targets: readonly MoveTarget[];
  onMove: (target: MoveTarget) => void;
}) {
  const [only] = targets;
  if (only === undefined) {
    return null;
  }
  if (targets.length === 1) {
    return (
      <DropdownMenuItem
        onSelect={() => {
          onMove(only);
        }}
      >
        <FolderInput aria-hidden="true" />
        Move to {only.name}
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FolderInput aria-hidden="true" />
        Move to organization
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {targets.map((target) => (
          <DropdownMenuItem
            key={target.orgId}
            onSelect={() => {
              onMove(target);
            }}
          >
            {target.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export function TaskMenu({
  branch,
  canArchive,
  onRename,
  onCopyBranch,
  onArchive,
  moveTargets,
  onMoveToOrganisation,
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
        <MoveItems targets={moveTargets} onMove={onMoveToOrganisation} />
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
