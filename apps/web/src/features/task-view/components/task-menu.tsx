import {
  Archive,
  Copy,
  Ellipsis,
  FolderInput,
  Pencil,
  Tag,
} from "lucide-react";
import { useRef } from "react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { FlowEntryItems } from "~/components/flow-entry-items";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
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
import type { MoveTarget } from "~/hooks/use-move-request";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";
import { shortcutText } from "~/lib/shortcut-keys";

type TaskMenuProps = {
  branch: string | null;
  canArchive: boolean;
  onRename: (() => void) | null;
  onAddLabel: ((opener: HTMLElement | null) => void) | null;
  onCopyBranch: (branch: string) => void;
  onArchive: () => void;
  moveTargets: readonly MoveTarget[];
  onMove: (target: MoveTarget, opener: HTMLElement | null) => void;
  flowEntries: readonly FlowEntry[];
  onFlowEntry: (id: FlowEntryId) => void;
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
  onAddLabel,
  onCopyBranch,
  onArchive,
  moveTargets,
  onMove,
  flowEntries,
  onFlowEntry,
}: TaskMenuProps) {
  const keymap = useKeymap();
  const renaming = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={trigger}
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
        className="w-auto min-w-48"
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
        {onAddLabel !== null && (
          <DropdownMenuItem
            onSelect={() => {
              onAddLabel(trigger.current);
            }}
          >
            <Tag aria-hidden="true" />
            Add a label
            <DropdownMenuShortcut>
              {shortcutText("label-task", keymap)}
            </DropdownMenuShortcut>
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
        <MoveItems
          targets={moveTargets}
          onMove={(target) => {
            onMove(target, trigger.current);
          }}
        />
        {flowEntries.length > 0 && <DropdownMenuSeparator />}
        <FlowEntryItems
          menu="dropdown"
          entries={flowEntries}
          onRun={onFlowEntry}
        />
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
