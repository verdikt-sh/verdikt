import * as React from "react";

import { DropHint } from "~/components/ui/drop-hint";
import {
  INPUT_GROUP_PROMPT_TEXT_BOX,
  InputGroupTextarea,
} from "~/components/ui/input-group";
import { TEXTAREA_TEXT_ROLES } from "~/components/ui/textarea";
import { cn } from "~/lib/cn";
import { withTextRole } from "~/lib/text-role";

const LAST_LINE_KEEPER = "\u200B";

function PromptFieldRoot({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-field"
      className={cn(
        "relative flex w-full [anchor-scope:--prompt-token]",
        className,
      )}
      {...props}
    />
  );
}

function PromptFieldMark({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-field-mark"
      className={cn(
        "rounded-[calc(var(--radius)-4px)] bg-brand/12 text-brand ring-2 ring-brand/12",
        className,
      )}
      {...props}
    />
  );
}

function PromptFieldToken({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-field-token"
      className={cn("[anchor-name:--prompt-token]", className)}
      {...props}
    />
  );
}

function PromptFieldTextarea({
  mirror,
  className,
  onScroll,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupTextarea>, "size"> & {
  mirror: React.ReactNode;
}) {
  const mirrorRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const shown = mirrorRef.current;
    const field = shown?.nextElementSibling;
    if (shown && field instanceof HTMLTextAreaElement) {
      shown.scrollTop = field.scrollTop;
    }
  });

  return (
    <>
      <div
        ref={mirrorRef}
        aria-hidden="true"
        data-slot="prompt-field-mirror"
        className={withTextRole(
          TEXTAREA_TEXT_ROLES.prompt,
          "pointer-events-none absolute inset-0 overflow-hidden",
          INPUT_GROUP_PROMPT_TEXT_BOX,
        )}
      >
        {mirror}
        {LAST_LINE_KEEPER}
      </div>
      <InputGroupTextarea
        size="prompt"
        className={cn(
          "relative max-h-[40vh] overflow-y-auto text-transparent caret-foreground",
          className,
        )}
        onScroll={(event) => {
          if (mirrorRef.current !== null) {
            mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
          }
          onScroll?.(event);
        }}
        {...props}
      />
    </>
  );
}

function PromptFieldList({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      role="listbox"
      data-slot="prompt-field-list"
      className={cn(
        "absolute top-9.5 left-3 z-20 [position-anchor:--prompt-token] [position-visibility:anchors-visible] supports-[top:anchor(bottom)]:top-[calc(anchor(bottom,--spacing(8.25))+(--spacing(1.25)))] max-h-74 w-[440px] max-w-[calc(100%-1.5rem)] animate-in overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg duration-100 fade-in-0 zoom-in-95",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function PromptFieldListHeader({
  title,
  source,
  hint,
}: {
  title: string;
  source?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div
      role="presentation"
      data-slot="prompt-field-list-header"
      className="sticky top-0 z-10 flex items-center gap-1.5 bg-popover px-2 pt-1 pb-1.5 text-menu-label-muted shadow-[0_-4px_var(--popover)]"
    >
      <span>{title}</span>
      {source === undefined ? null : (
        <span className="font-mono font-normal">{source}</span>
      )}
      {hint === undefined ? null : (
        <span className="ml-auto flex items-center gap-1.5 font-normal">
          {hint}
        </span>
      )}
    </div>
  );
}

function PromptFieldOption({
  label,
  description,
  badge,
  selected,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  label: string;
  description: string | null;
  badge?: React.ReactNode;
  selected: boolean;
}) {
  const option = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (selected && typeof option.current?.scrollIntoView === "function") {
      option.current.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);

  return (
    <div
      ref={option}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      data-slot="prompt-field-option"
      className={cn(
        "flex h-8 cursor-pointer items-center gap-3 rounded-md px-2 select-none aria-selected:bg-accent",
        className,
      )}
      {...props}
    >
      <span className="shrink-0 font-mono text-row">{label}</span>
      {badge}
      {description === null ? null : (
        <span className="min-w-0 truncate text-note-muted">{description}</span>
      )}
    </div>
  );
}

function PromptFieldDropHint({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <DropHint
      data-slot="prompt-field-drop-hint"
      tone="card"
      title={title}
      detail={detail}
    />
  );
}

export {
  PromptFieldDropHint,
  PromptFieldList,
  PromptFieldListHeader,
  PromptFieldMark,
  PromptFieldOption,
  PromptFieldRoot,
  PromptFieldTextarea,
  PromptFieldToken,
};
