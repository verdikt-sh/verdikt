import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";

import { withTextRole } from "~/lib/text-role";

const SIDEBAR_ROW =
  "hover:bg-sidebar-accent focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0 [&_svg]:text-muted-foreground";

const SIDEBAR_NAV = `hover:text-sidebar-foreground ${SIDEBAR_ROW}`;

const FILE_ROW =
  "w-full justify-start gap-2 rounded-md px-2 text-left font-normal transition-colors duration-75";

const SMALL =
  "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-clip-padding font-medium whitespace-nowrap transition-transform outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        "outline-brand":
          "border-brand/50 bg-background text-brand hover:bg-muted dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive-ink hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
        "inline-link": "text-foreground underline-offset-2 hover:underline",
        "sentence-link": "text-foreground underline underline-offset-2",
        "brand-link": "text-brand underline-offset-2 hover:underline",
        "info-link": "text-info underline-offset-2 hover:underline",
        "banner-dismiss":
          "rounded-full border-border bg-background text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover/stack:opacity-100 hover:text-foreground focus-visible:opacity-100 active:not-aria-[haspopup]:translate-y-0 dark:border-input dark:bg-muted",
        unread:
          "bg-brand text-brand-foreground hover:bg-brand/90 aria-expanded:bg-brand/90",
        "ghost-locked": "cursor-default text-foreground/40",
        "ghost-muted":
          "text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        "toggle-muted":
          "text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-accent aria-pressed:text-brand dark:hover:bg-muted/50",
        "choice-card":
          "border-border font-normal text-foreground hover:border-foreground/20 aria-pressed:border-ring aria-pressed:ring-1 aria-pressed:ring-ring",
        "ghost-toggle":
          "text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground dark:hover:bg-muted/50",
        "sidebar-nav": `text-foreground aria-expanded:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium ${SIDEBAR_ROW}`,
        "sidebar-result": `text-foreground data-selected:bg-sidebar-accent ${SIDEBAR_ROW}`,
        "sidebar-nav-muted": `text-muted-foreground ${SIDEBAR_NAV}`,
        "sidebar-entry": `text-sidebar-foreground/85 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-foreground aria-disabled:hover:bg-transparent aria-disabled:hover:text-sidebar-foreground/85 ${SIDEBAR_NAV}`,
        "file-row":
          "text-foreground hover:bg-accent focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0 data-open:bg-accent",
        "file-row-cover":
          "text-foreground before:absolute before:inset-0 before:-z-10 before:rounded-md before:transition-colors before:duration-75 hover:before:bg-accent focus-visible:border-transparent focus-visible:ring-0 focus-visible:before:ring-2 focus-visible:before:ring-ring/60 active:not-aria-[haspopup]:translate-none",
        "step-row":
          "text-foreground hover:bg-muted/60 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-0",
        "file-band":
          "text-foreground hover:bg-accent/50 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset active:not-aria-[haspopup]:translate-y-0 aria-pressed:bg-accent",
        "list-row-cover":
          "text-foreground after:absolute after:inset-0 focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset active:not-aria-[haspopup]:translate-none",
        "file-option":
          "text-foreground focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0 data-selected:bg-accent",
        grip: "cursor-grab touch-none text-muted-foreground/60 hover:text-foreground data-[dragging=true]:text-foreground focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0",
        "edge-handle":
          "rounded-none before:h-10 before:w-1 before:rounded-full before:bg-border before:transition-transform before:duration-150 before:content-[''] hover:before:scale-y-140 hover:before:bg-ring active:before:scale-y-160 focus-visible:border-transparent focus-visible:ring-0 focus-visible:before:bg-ring active:not-aria-[haspopup]:translate-y-0",
        "edge-zone":
          "text-transparent focus-visible:border-transparent active:not-aria-[haspopup]:translate-y-0",
        "graph-node":
          "border-border bg-card text-left font-normal hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0 aria-pressed:ring-2 aria-pressed:ring-ring/60 aria-[current=step]:border-2 aria-[current=step]:border-foreground data-[reached=false]:border-dashed data-[reached=false]:text-muted-foreground data-[tone=success]:border-success/60 data-[tone=warning]:border-warning/60 data-[tone=destructive]:border-destructive/60 data-[change=removed]:border-dashed data-[dimmed=true]:not-aria-pressed:opacity-50",
        "graph-box":
          "border-foreground/25 bg-muted text-left font-normal text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 active:not-aria-[haspopup]:translate-y-0 aria-pressed:ring-2 aria-pressed:ring-ring/60",
        "output-chip":
          "border-border bg-card font-normal text-foreground hover:bg-muted aria-expanded:bg-muted active:not-aria-[haspopup]:translate-y-0",
        keys: "text-foreground after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-md hover:after:bg-foreground/5 focus-visible:border-transparent focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/60 active:not-aria-[haspopup]:translate-none data-[recording=true]:after:bg-foreground/5 data-[recording=true]:after:ring-1 data-[recording=true]:after:ring-foreground",
        "picture-tile":
          "text-left font-normal text-muted-foreground focus-visible:border-transparent focus-visible:ring-0 active:not-aria-[haspopup]:translate-y-0 aria-pressed:font-medium aria-pressed:text-foreground",
        caution:
          "border-warning/25 bg-warning/8 text-warning hover:border-warning/60 aria-expanded:border-warning/60",
        "table-row":
          "border-0 text-foreground after:absolute after:inset-0 focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset active:not-aria-[haspopup]:translate-none!",
        "chart-bar":
          "group/bar rounded-t-sm rounded-b-none border-0 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:not-aria-[haspopup]:translate-y-0 aria-disabled:cursor-default aria-disabled:opacity-100",
        "table-sort":
          "gap-1 text-muted-foreground hover:text-foreground active:not-aria-[haspopup]:translate-y-0",
        "table-row-action":
          "relative z-10 text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100",
        cover:
          "absolute inset-0 cursor-zoom-in rounded-[inherit] border-0 active:not-aria-[haspopup]:translate-y-0",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 text-sm has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: `${SMALL} text-[0.8rem] leading-compact`,
        "list-action": `${SMALL} leading-compact`,
        lg: "h-9 gap-1.5 px-2.5 text-sm has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8 text-sm",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] text-sm in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] text-sm in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9 text-sm",
        "chart-bar": "h-full px-px py-0",
        "nav-row":
          "h-7 w-full justify-start gap-2 rounded-md border-0 px-2 text-left font-normal",
        note: "h-6 min-w-6 gap-1 rounded-md px-1 font-normal [&_svg:not([class*='size-'])]:size-3",
        "prompt-choice": `${SMALL} gap-1.5 font-normal`,
        "file-row": `h-8 ${FILE_ROW}`,
        "file-row-stay": `h-11 ${FILE_ROW}`,
        "step-row":
          "h-9 w-full justify-start gap-2.5 px-2 text-left font-normal",
        "file-band":
          "h-7 w-full justify-start gap-2 rounded-none px-4 text-left font-normal transition-colors duration-75",
        "folder-row":
          "size-full justify-start gap-2 rounded-none border-0 px-4 text-left font-normal",
        "run-row":
          "grid h-10 w-full grid-cols-[1rem_minmax(0,7.5rem)_minmax(0,1fr)_auto] gap-3 rounded-none border-0 px-0 text-left font-normal",
        "edge-handle": "h-16 w-3 text-sm",
        grip: "h-7 w-5 rounded-sm [&_svg:not([class*='size-'])]:size-3.5",
        inline: "h-auto rounded-sm p-0 font-normal",
        dot: "size-5 [&_svg:not([class*='size-'])]:size-3",
        "edge-zone": "h-auto w-4 rounded-none p-0",
        "picture-tile":
          "h-auto w-full flex-col items-stretch gap-2 rounded-md border-0 p-0",
        cover: "h-auto p-0",
        chip: "h-auto max-w-72 gap-1.5 rounded-md px-1.5 py-0.5 [&_svg:not([class*='size-'])]:size-3",
        "label-chip":
          "h-6 max-w-56 min-w-0 shrink justify-start gap-1 rounded-md px-2 [&_svg:not([class*='size-'])]:size-3",
        keys: "h-7 justify-end gap-1.5 rounded-md border-0 px-0 font-normal",
        "graph-node":
          "size-full flex-col items-stretch justify-center gap-0.5 rounded-md px-2.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

const TEXT_ROLES: Partial<Record<ButtonSize, string>> = {
  "nav-row": "text-item",
  "list-action": "text-row",
  "prompt-choice": "text-row",
  "file-row": "text-item",
  "file-row-stay": "text-item",
  "file-band": "text-item",
  "folder-row": "text-item",
  "run-row": "text-item",
  chip: "text-tag",
  "label-chip": "text-tag",
  note: "text-label",
};

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={withTextRole(
        TEXT_ROLES[size ?? "default"],
        buttonVariants({ variant, size, className }),
      )}
      {...props}
    />
  );
}

export { Button, buttonVariants };
