import type * as React from "react";

import { cn } from "~/lib/cn";

type KbdTone = "default" | "on-primary" | "on-destructive";

function Kbd({
  className,
  tone = "default",
  ...props
}: React.ComponentProps<"kbd"> & { tone?: KbdTone }) {
  return (
    <kbd
      data-slot="kbd"
      data-tone={tone}
      className={cn(
        "data-[tone=on-primary]:bg-primary-foreground/10 data-[tone=on-primary]:text-primary-foreground data-[tone=on-destructive]:bg-transparent data-[tone=on-destructive]:text-current pointer-events-none inline-flex h-[18px] w-fit min-w-[18px] items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-[11px] font-medium text-muted-foreground select-none in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-background/10 [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      {...props}
    />
  );
}

function KbdGroup({
  className,
  tone = "default",
  ...props
}: React.ComponentProps<"kbd"> & { tone?: KbdTone }) {
  return (
    <kbd
      data-slot="kbd-group"
      data-tone={tone}
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
