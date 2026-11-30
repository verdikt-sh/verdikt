import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { Slot } from "radix-ui";
import * as React from "react";

import { cn } from "~/lib/cn";

const tabVariants = cva(
  "group/tab relative flex h-7 max-w-50 min-w-0 shrink-0 items-center gap-1.5 rounded-md pr-1 pl-2 transition-colors duration-75 select-none data-lifted:opacity-45",
  {
    variants: {
      state: {
        shown: "bg-accent text-row",
        hidden: "text-row-muted hover:bg-accent/60 hover:text-foreground",
      },
    },
    defaultVariants: { state: "hidden" },
  },
);

const tabCloseVariants = cva(
  "relative z-10 flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60",
  {
    variants: {
      state: {
        shown: "opacity-100",
        hidden: "opacity-0 group-hover/tab:opacity-100",
      },
    },
    defaultVariants: { state: "hidden" },
  },
);

type TabState = NonNullable<VariantProps<typeof tabVariants>["state"]>;

function TabStrip({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="tablist"
      data-slot="tab-strip"
      className={cn(
        "app-no-drag flex min-w-0 flex-1 scroll-px-4 items-center gap-0.5 overflow-x-auto py-1 scrollbar-none data-overflow-end:mask-r-from-[calc(100%-16px)] data-overflow-start:mask-l-from-[calc(100%-16px)]",
        className,
      )}
      {...props}
    />
  );
}

function TabStripTab({
  className,
  shown,
  lifted = false,
  ...props
}: React.ComponentProps<"div"> & { shown: boolean; lifted?: boolean }) {
  const state: TabState = shown ? "shown" : "hidden";
  return (
    <div
      data-slot="tab-strip-tab"
      data-tab=""
      data-shown={shown ? "" : undefined}
      data-lifted={lifted ? "" : undefined}
      className={cn(tabVariants({ state }), className)}
      {...props}
    />
  );
}

function TabStripTrigger({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      role="tab"
      data-slot="tab-strip-trigger"
      className={cn(
        "flex min-w-0 items-center gap-1.5 rounded-sm outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring/60 [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

function TabStripClose({
  className,
  shown,
  ...props
}: React.ComponentProps<"button"> & { shown: boolean }) {
  const state: TabState = shown ? "shown" : "hidden";
  return (
    <button
      type="button"
      aria-hidden="true"
      tabIndex={-1}
      data-slot="tab-strip-close"
      className={cn(tabCloseVariants({ state }), className)}
      {...props}
    >
      <X aria-hidden="true" className="size-3" />
    </button>
  );
}

function TabStripDropBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      data-slot="tab-strip-drop-bar"
      className={cn(
        "pointer-events-none fixed top-(--drop-top) left-(--drop-left) z-70 h-(--drop-height) w-0.5 rounded-full bg-brand transition-[left] duration-100 ease-out",
        className,
      )}
      {...props}
    />
  );
}

function TabStripDragChip({
  className,
  dropping,
  ...props
}: React.ComponentProps<"div"> & { dropping: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-slot="tab-strip-drag-chip"
      data-dropping={dropping ? "" : undefined}
      className={cn(
        "pointer-events-none fixed top-[calc(var(--drag-y)+12px)] left-[calc(var(--drag-x)+10px)] z-70 flex h-7 max-w-55 items-center gap-1.5 rounded-md border bg-popover px-2 text-row opacity-70 shadow-lg data-dropping:opacity-100 [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

export {
  TabStrip,
  TabStripClose,
  TabStripDragChip,
  TabStripDropBar,
  TabStripTab,
  TabStripTrigger,
};
