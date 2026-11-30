import type { Document } from "@repo/sdk";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { BranchLine } from "~/features/reader/components/files/branch-line";
import { FilesView } from "~/features/reader/components/files/files-view";
import type { OfferActions } from "~/features/reader/components/files/offer-group";

type AddFilePopoverProps = {
  taskId: string;
  branch: string | null;
  worktreePath: string | null;
  documents: readonly Document[] | null;
  failed: boolean;
  openTabs: readonly string[];
  readAt: Date;
  onCopyBranch: (branch: string) => void;
  onWarm: () => void;
  offers?: OfferActions;
  onDropFiles?: (files: readonly File[]) => void;
};

function searchFieldIn(content: Element | null): HTMLElement | null {
  const field = content?.querySelector('[role="combobox"]') ?? null;
  return field instanceof HTMLElement ? field : null;
}

export function focusSearch(event: Event): void {
  const field =
    event.target instanceof Element ? searchFieldIn(event.target) : null;
  if (field === null) return;
  event.preventDefault();
  field.focus();
}

export function AddFilePopover({
  branch,
  onCopyBranch,
  ...files
}: AddFilePopoverProps) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      searchFieldIn(content.current)?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [open]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label="Open a file"
              className="app-no-drag ml-0.5 shrink-0"
            >
              <Plus aria-hidden="true" className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Open a file</TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={content}
        size="files"
        align="start"
        sideOffset={8}
        aria-label="Files of the task"
        onOpenAutoFocus={focusSearch}
      >
        <FilesView
          {...files}
          onOpened={() => {
            setOpen(false);
          }}
          header={
            branch === null ? null : (
              <div className="flex h-9 shrink-0 items-center border-b px-3">
                <BranchLine branch={branch} onCopy={onCopyBranch} />
              </div>
            )
          }
        />
      </PopoverContent>
    </Popover>
  );
}
