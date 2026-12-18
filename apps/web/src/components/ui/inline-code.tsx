import type * as React from "react";

import { cn } from "~/lib/cn";

const INLINE_CODE_CHIP = "rounded-[4px] bg-muted";

function InlineCode({ className, ...props }: React.ComponentProps<"code">) {
  return (
    <code
      data-slot="inline-code"
      className={cn(
        INLINE_CODE_CHIP,
        "px-[0.34em] py-[0.12em] font-mono text-[0.855em] text-foreground [font-variant-ligatures:none]",
        className,
      )}
      {...props}
    />
  );
}

export { INLINE_CODE_CHIP, InlineCode };
