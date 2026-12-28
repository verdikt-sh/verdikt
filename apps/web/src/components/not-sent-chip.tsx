import { CloudOff } from "lucide-react";

import { UnsentMainButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { UnsentCopyButton } from "~/components/unsent-copy-button";
import { useFocusMovesOn } from "~/hooks/use-focus-moves-on";
import type { UnsentActions } from "~/hooks/use-unsent-actions";
import { cn } from "~/lib/cn";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type NotSentChipProps = {
  actions: UnsentActions;
  className?: string | undefined;
};

function nextToTheMark(mark: HTMLElement): HTMLElement | null {
  return (
    mark.closest("article, [role=article]")?.querySelector("textarea") ??
    mark.closest("main, [role=main]")?.querySelector("button, a[href]") ??
    null
  );
}

export function NotSentChip({ actions, className }: NotSentChipProps) {
  const { mark, subject, reason, triedAgain, main, copy } = actions;
  const { near, inside } = useFocusMovesOn(nextToTheMark);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          ref={near}
          variant="caution"
          size="chip"
          className={cn("shrink-0", className)}
        >
          {mark}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={inside}
        align="start"
        size="about"
        aria-label={UNSENT_TEXTS.mark}
      >
        <div className="flex items-start gap-2.5">
          <CloudOff
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-warning"
          />
          <div className="min-w-0">
            <p className="text-body font-medium">{subject}</p>
            <p className="mt-0.5 text-row-muted">{reason}</p>
            <p role="status" className="text-row-muted">
              {triedAgain ? UNSENT_TEXTS.triedAgain : null}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 pl-6.5">
          {main !== null ? <UnsentMainButton action={main} /> : null}
          {copy !== null ? <UnsentCopyButton copy={copy} /> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
