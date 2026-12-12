import type * as React from "react";

import { cn } from "~/lib/cn";

function Progress({
  className,
  value,
  tone = "brand",
  ...props
}: Omit<React.ComponentProps<"progress">, "max" | "value"> & {
  value: number;
  tone?: "brand" | "warning";
}) {
  return (
    <progress
      data-slot="progress"
      data-tone={tone}
      max={100}
      value={value}
      className={cn(
        "block h-1.5 w-full appearance-none overflow-hidden rounded-full",
        className,
      )}
      {...props}
    />
  );
}

export { Progress };
