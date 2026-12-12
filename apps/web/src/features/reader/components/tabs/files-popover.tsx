import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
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
import { useFilesOpener } from "~/features/reader/hooks/use-files-opener";
import { useHeldTyping } from "~/features/reader/hooks/use-held-typing";
import { searchFieldIn } from "~/features/reader/lib/files-search-field";

type FilesPopoverProps = {
  branch: string | null;
  onCopyBranch: (branch: string) => void;
  children: (close: () => void) => React.ReactNode;
};

function focusSearch(event: Event): void {
  const field =
    event.target instanceof Element ? searchFieldIn(event.target) : null;
  if (field === null) return;
  event.preventDefault();
  field.focus();
}

export function FilesPopover({
  branch,
  onCopyBranch,
  children,
}: FilesPopoverProps) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const typing = useHeldTyping();
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      searchFieldIn(content.current)?.focus();
      typing.release();
    });
    return () => {
      cancelAnimationFrame(frame);
      typing.release();
    };
  }, [open, typing]);
  useFilesOpener(() => {
    typing.hold();
    if (open) {
      searchFieldIn(content.current)?.focus();
      typing.release();
      return;
    }
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setOpen(true);
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) opener.current = null;
        setOpen(next);
      }}
    >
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
        <TooltipContent>
          Open a file <ShortcutHint id="open-file" />
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={content}
        size="files"
        align="start"
        sideOffset={8}
        aria-label="Files of the task"
        onOpenAutoFocus={focusSearch}
        onInteractOutside={() => {
          opener.current = null;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current === null) return;
          event.preventDefault();
          opener.current.focus({ preventScroll: true });
          opener.current = null;
        }}
      >
        {branch === null ? null : (
          <div className="flex h-9 shrink-0 items-center border-b px-3">
            <BranchLine branch={branch} onCopy={onCopyBranch} />
          </div>
        )}
        {children(() => {
          setOpen(false);
        })}
      </PopoverContent>
    </Popover>
  );
}
