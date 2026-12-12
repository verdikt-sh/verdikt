import type { ReactNode } from "react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "~/components/ui/popover";
import { Textarea } from "~/components/ui/textarea";

type ReportPopoverProps = {
  open: boolean;
  anchor: () => DOMRect;
  words: string;
  details: ReactNode;
  onWords: (words: string) => void;
  onReview: () => void;
  onClose: () => void;
  onReturnFocus: () => void;
};

const ROOM = 12;

export function ReportPopover({
  open,
  anchor,
  words,
  details,
  onWords,
  onReview,
  onClose,
  onReturnFocus,
}: ReportPopoverProps) {
  const leftByPointer = useRef(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <PopoverAnchor at={anchor} />
      <PopoverContent
        size="report"
        side="top"
        align="start"
        collisionPadding={ROOM}
        aria-label="Report a problem"
        onPointerDownOutside={() => {
          leftByPointer.current = true;
        }}
        onFocusOutside={(event) => {
          event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (open && !leftByPointer.current) onReturnFocus();
        }}
      >
        <div className="flex flex-col gap-2 p-3">
          <p className="text-item-title">Report a problem</p>
          <Textarea
            text="body"
            aria-label="What happened?"
            placeholder="What happened?"
            className="max-h-60"
            value={words}
            onChange={(event) => {
              onWords(event.target.value);
            }}
          />
          {details}
        </div>
        <div className="flex justify-end gap-2 border-t px-3 py-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={words.trim() === ""} onClick={onReview}>
            Review
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
