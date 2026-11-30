import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import {
  InputGroup,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group";
import { Kbd } from "~/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { formatCount } from "~/lib/format";

type FindBarProps = {
  label?: string;
  query: string;
  current: number;
  total: number;
  pending: boolean;
  focusToken: number;
  onQuery: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
};

function focusAndSelect(input: HTMLInputElement | null): void {
  input?.focus();
  input?.select();
}

function counterOf({
  query,
  current,
  total,
  pending,
}: Pick<FindBarProps, "query" | "current" | "total" | "pending">): string {
  if (query.trim() === "" || pending) return "";
  if (total === 0) return "No results";
  return `${formatCount(current)} of ${formatCount(total)}`;
}

function BarButton({
  label,
  hint,
  keys,
  onClick,
  children,
}: {
  label: string;
  hint: string;
  keys: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <InputGroupButton
          variant="ghost-muted"
          size="icon-xs"
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </InputGroupButton>
      </TooltipTrigger>
      <TooltipContent>
        <span>{hint}</span>
        <Kbd>{keys}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

export function FindBar({
  label = "Find in document",
  query,
  current,
  total,
  pending,
  focusToken,
  onQuery,
  onNext,
  onPrevious,
  onClose,
}: FindBarProps) {
  const counter = counterOf({ query, current, total, pending });
  const none = counter === "No results";

  return (
    <div
      role="search"
      className="absolute top-2 right-5 z-40 w-85 max-w-[calc(100%-2.5rem)] rounded-md bg-popover shadow-lg"
    >
      <InputGroup variant="search" className="h-9">
        <Search
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <InputGroupInput
          key={focusToken}
          ref={focusAndSelect}
          aria-label={label}
          placeholder={label}
          value={query}
          spellCheck={false}
          onChange={(event) => {
            onQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              if (event.shiftKey) onPrevious();
              else onNext();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <span
          aria-live="polite"
          className={
            none
              ? "shrink-0 px-1 text-detail text-destructive tabular-nums"
              : "shrink-0 px-1 text-detail-muted tabular-nums"
          }
        >
          {counter}
        </span>
        <BarButton
          label="Previous match"
          hint="Previous"
          keys="⇧↵"
          onClick={onPrevious}
        >
          <ChevronUp aria-hidden="true" className="size-3.5" />
        </BarButton>
        <BarButton label="Next match" hint="Next" keys="↵" onClick={onNext}>
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </BarButton>
        <BarButton label="Close find" hint="Close" keys="Esc" onClick={onClose}>
          <X aria-hidden="true" className="size-3.5" />
        </BarButton>
      </InputGroup>
    </div>
  );
}
