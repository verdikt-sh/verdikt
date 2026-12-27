import { cva, type VariantProps } from "class-variance-authority";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "~/lib/cn";

const radioGroupVariants = cva("", {
  variants: {
    layout: {
      stack: "grid gap-3",
      row: "flex flex-wrap gap-2",
      list: "-mx-2 grid gap-0.5",
      segments: "flex w-fit rounded-md bg-muted p-0.5",
    },
  },
  defaultVariants: { layout: "stack" },
});

function RadioGroup({
  className,
  layout,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root> &
  VariantProps<typeof radioGroupVariants>) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn(radioGroupVariants({ layout }), className)}
      {...props}
    />
  );
}

const radioGroupItemVariants = cva(
  "group/radio cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "size-3.5 shrink-0 rounded-full",
        stretched:
          "size-3.5 shrink-0 rounded-full after:absolute after:inset-0 after:rounded-lg",
        card: "flex min-w-0 flex-col rounded-lg border p-1.5 text-left hover:border-foreground/20 data-[state=checked]:border-ring data-[state=checked]:ring-1 data-[state=checked]:ring-ring",
        segment:
          "h-6 rounded-[5px] px-2.5 text-command whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-xs data-[state=checked]:ring-1 data-[state=checked]:ring-foreground/10 focus-visible:ring-2 focus-visible:ring-ring dark:data-[state=checked]:bg-accent",
        row: "flex min-h-9 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-item hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
        chip: "h-7 max-w-full truncate rounded-[min(var(--radius-md),12px)] border px-2.5 text-[0.8rem] leading-compact hover:border-foreground/20 data-[state=checked]:border-ring data-[state=checked]:ring-1 data-[state=checked]:ring-ring",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function RadioGroupMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="radio-group-mark"
      className={cn(
        "flex size-3.5 shrink-0 items-center justify-center rounded-full border border-input group-data-[state=checked]/radio:border-primary group-data-[state=checked]/radio:bg-primary",
        className,
      )}
    >
      <span className="hidden size-1.5 rounded-full bg-primary-foreground group-data-[state=checked]/radio:block" />
    </span>
  );
}

function RadioGroupItem({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item> &
  VariantProps<typeof radioGroupItemVariants>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      data-variant={variant}
      className={cn(radioGroupItemVariants({ variant }), className)}
      {...props}
    >
      {children ?? <RadioGroupMark />}
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem, RadioGroupMark };
