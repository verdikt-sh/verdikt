import { Popover as PopoverPrimitive } from "radix-ui";
import * as React from "react";

import { Popover, PopoverAnchor } from "~/components/ui/popover";
import { cn } from "~/lib/cn";

type FieldListProps = Omit<
  React.ComponentProps<typeof PopoverPrimitive.Content>,
  "align" | "side"
> & {
  field: React.RefObject<HTMLElement | null>;
  at: () => DOMRect;
  onClose: () => void;
  waiting?: boolean;
};

function prevented(event: Event | React.SyntheticEvent): void {
  event.preventDefault();
}

function isOutOf(place: DOMRect, area: DOMRect): boolean {
  return place.bottom <= area.top || place.top >= area.bottom;
}

function FieldList({
  field,
  at,
  onClose,
  waiting = false,
  className,
  children,
  ...props
}: FieldListProps) {
  const closeOutOfSight = React.useEffectEvent((event: Event) => {
    const area = event.target;
    if (
      area instanceof Element &&
      area.contains(field.current) &&
      isOutOf(at(), area.getBoundingClientRect())
    ) {
      onClose();
    }
  });
  React.useEffect(() => {
    const onScroll = (event: Event): void => {
      closeOutOfSight(event);
    };
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <PopoverAnchor at={at} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          role={waiting ? "status" : "listbox"}
          data-slot="field-list"
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          updatePositionStrategy="always"
          onOpenAutoFocus={prevented}
          onCloseAutoFocus={prevented}
          onInteractOutside={prevented}
          onMouseDown={prevented}
          className={cn(
            "@container z-50 max-h-[min(--spacing(74),var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) max-w-(--radix-popover-content-available-width) overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none",
            waiting ? "appear-late" : "animate-in duration-100 fade-in-0",
            className,
          )}
          {...props}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </Popover>
  );
}

function FieldListGroup({
  title,
  source,
  hint,
  children,
}: {
  title: string;
  source: string | null;
  hint: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleId = React.useId();
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-slot="field-list-group"
      className="not-first:mt-1"
    >
      <div
        role="presentation"
        data-slot="field-list-header"
        className="sticky top-0 z-10 flex items-center gap-1.5 bg-popover px-2 pt-1 pb-1.5 text-menu-label-muted shadow-[0_-4px_var(--popover)]"
      >
        <span id={titleId} className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0">{title}</span>
          {source === null ? null : (
            <>
              {" "}
              <span className="truncate font-mono font-normal">{source}</span>
            </>
          )}
        </span>
        {hint === null ? null : (
          <span className="ml-auto hidden shrink-0 items-center gap-1.5 font-normal @2xs:flex">
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function FieldListOption({
  selected,
  className,
  ...props
}: React.ComponentProps<"div"> & { selected: boolean }) {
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
      data-slot="field-list-option"
      className={cn(
        "flex h-8 scroll-mt-8 cursor-pointer items-center gap-3 rounded-md px-2 select-none aria-selected:bg-accent",
        className,
      )}
      {...props}
    />
  );
}

export { FieldList, FieldListGroup, FieldListOption };
