import type * as React from "react";

import { cn } from "~/lib/cn";

function ExternalLink({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"a">, "target" | "rel"> & { href: string }) {
  return (
    <a
      data-slot="external-link"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "rounded-xs text-brand underline decoration-brand/35 underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      {children}
    </a>
  );
}

export { ExternalLink };
