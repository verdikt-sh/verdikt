import { cva, type VariantProps } from "class-variance-authority";
import { Popover as PopoverPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "~/lib/cn";

const popoverContentVariants = cva(
  "z-50 flex origin-(--radix-popover-content-transform-origin) flex-col rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
  {
    variants: {
      size: {
        default: "w-72 gap-2.5 p-2.5 text-body",
        files: "max-h-[min(440px,70vh)] w-90 gap-0 p-0",
        comments: "w-90 gap-0 p-0",
        choices:
          "max-h-[min(28rem,var(--radix-popover-content-available-height))] w-60 gap-0 overflow-hidden p-0",
        dates: "w-auto max-w-[calc(100vw-1.5rem)] flex-row flex-wrap gap-0 p-0",
        branches:
          "max-h-[min(22rem,var(--radix-popover-content-available-height))] w-80 gap-0 p-0",
        skills:
          "max-h-[min(22rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-1.5rem)] gap-0 p-0",
        about: "w-80 max-w-[calc(100vw-1.5rem)] gap-3 p-4",
        report:
          "max-h-(--radix-popover-content-available-height) w-90 max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto p-0",
      },
    },
    defaultVariants: { size: "default" },
  },
);

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverAnchor({ at }: { at: () => DOMRect }) {
  const [virtualRef] = React.useState(() => ({
    current: { getBoundingClientRect: at },
  }));
  return <PopoverPrimitive.Anchor virtualRef={virtualRef} />;
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  collisionPadding = 8,
  size = "default",
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> &
  VariantProps<typeof popoverContentVariants>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(popoverContentVariants({ size }), className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
