import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/cn";

const externalLinkVariants = cva("outline-none", {
  variants: {
    variant: {
      default:
        "rounded-xs text-brand underline decoration-brand/35 underline-offset-3 hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring",
      chip: `${buttonVariants({ variant: "output-chip", size: "chip" })} text-tag data-open:bg-muted`,
    },
  },
  defaultVariants: { variant: "default" },
});

function ExternalLink({
  className,
  variant,
  children,
  ...props
}: Omit<React.ComponentProps<"a">, "target" | "rel"> & {
  href: string;
} & VariantProps<typeof externalLinkVariants>) {
  return (
    <a
      data-slot="external-link"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(externalLinkVariants({ variant }), className)}
      {...props}
    >
      {children}
    </a>
  );
}

export { ExternalLink };
