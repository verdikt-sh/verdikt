import { cva, type VariantProps } from "class-variance-authority";
import { Switch as SwitchPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "~/lib/cn";

const switchVariants = cva(
  "peer inline-flex h-4.5 w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-input transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:data-[state=unchecked]:bg-input/80",
  {
    variants: {
      tone: {
        brand: "data-[state=checked]:bg-primary",
        neutral: "data-[state=checked]:bg-foreground",
      },
    },
    defaultVariants: { tone: "brand" },
  },
);

const switchThumbVariants = cva(
  "pointer-events-none block size-3.5 rounded-full bg-background shadow-xs ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-1px)] data-[state=unchecked]:translate-x-px",
  {
    variants: {
      tone: {
        brand: "dark:data-[state=checked]:bg-primary-foreground",
        neutral: "",
      },
    },
    defaultVariants: { tone: "brand" },
  },
);

function Switch({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> &
  VariantProps<typeof switchVariants>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(switchVariants({ tone }), className)}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={switchThumbVariants({ tone })}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
