import type * as React from "react";

import { cn } from "~/lib/cn";

function InlineCode({ className, ...props }: React.ComponentProps<"code">) {
  return (
    <code
      data-slot="inline-code"
      className={cn(
        "rounded-[4px] bg-muted px-[0.34em] py-[0.12em] font-mono text-[0.855em] text-foreground [font-variant-ligatures:none]",
        className,
      )}
      {...props}
    />
  );
}

export { InlineCode };
