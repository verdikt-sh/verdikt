import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";

import { withTextRole } from "~/lib/text-role";

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 whitespace-nowrap focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/90",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
        hint: "rounded-full border-border px-1.5 py-0 text-muted-foreground",
        tag: "h-auto rounded-md border-border px-1.5 py-0.5 text-muted-foreground",
        label:
          "h-6 max-w-56 min-w-0 shrink justify-start rounded-md border-border bg-card px-2 py-0 text-foreground",
        found:
          "h-6 max-w-72 min-w-0 shrink justify-start rounded-md border-dashed border-border px-2 py-0 text-muted-foreground",
        file: "h-auto rounded-md border-info/50 px-1.5 py-0.5 font-mono text-info",
        caution:
          "h-auto rounded-md border-warning/25 bg-warning/8 px-1.5 py-0.5 text-warning",
        source:
          "h-auto max-w-sm gap-1.5 rounded-md bg-muted px-1.5 py-0.5 text-foreground",
        yours: "h-auto rounded-md border-success/40 px-1.5 py-0.5 text-success",
        generated: "h-auto rounded-md border-brand/40 px-1.5 py-0.5 text-brand",
        edge: "h-auto rounded-sm border-border bg-card px-1 py-0 text-muted-foreground data-[taken=true]:border-foreground/40 data-[taken=true]:font-medium data-[taken=true]:text-foreground data-[tone=success]:border-success/40 data-[tone=success]:text-success data-[tone=destructive]:border-destructive/40 data-[tone=destructive]:text-destructive data-[change=removed]:line-through",
        change:
          "h-auto rounded-md border-border px-1.5 py-0.5 text-muted-foreground data-[tone=success]:border-success/40 data-[tone=success]:text-success data-[tone=warning]:border-warning/25 data-[tone=warning]:bg-warning/8 data-[tone=warning]:text-warning data-[tone=destructive]:border-destructive/25 data-[tone=destructive]:bg-destructive/8 data-[tone=destructive]:text-destructive",
        step: "w-5 rounded-full border-border p-0 text-muted-foreground tabular-nums data-[state=active]:border-info data-[state=active]:text-info data-[state=done]:border-transparent data-[state=done]:bg-foreground data-[state=done]:text-background",
        unread:
          "h-4 min-w-4 rounded-full bg-brand px-1 py-0 font-semibold text-brand-foreground tabular-nums",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

const TEXT_ROLES: Partial<Record<BadgeVariant, string>> = {
  hint: "text-chip",
  tag: "text-tag",
  label: "text-tag",
  found: "text-tag",
  file: "text-tag",
  caution: "text-tag",
  yours: "text-tag",
  generated: "text-tag",
  source: "text-tag",
  change: "text-tag",
  unread: "text-label",
  step: "text-label",
  edge: "text-label",
};

function badgeClasses(
  variant: BadgeVariant,
  className: string | undefined,
): string {
  const role = TEXT_ROLES[variant];
  return withTextRole(
    role,
    badgeVariants({ variant }),
    role === undefined && "text-xs font-medium",
    className,
  );
}

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={badgeClasses(variant ?? "default", className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
