import type { ReactNode } from "react";

import { cn } from "~/lib/cn";

export function ShownWithRoom({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex h-6 min-w-0 flex-wrap content-start items-center overflow-clip before:h-6 focus-within:shrink-0",
        className,
      )}
    >
      {children}
    </span>
  );
}
