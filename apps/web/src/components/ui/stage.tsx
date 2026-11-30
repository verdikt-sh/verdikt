import type * as React from "react";

import { cn } from "~/lib/cn";

type StageProps = React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "main";
  contentClassName?: string;
};

function Stage({
  as: Root = "div",
  className,
  contentClassName,
  children,
  ...props
}: StageProps) {
  return (
    <Root
      data-slot="stage"
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto", className)}
      {...props}
    >
      <div
        data-slot="stage-content"
        className={cn("my-auto w-full shrink-0 py-10", contentClassName)}
      >
        {children}
      </div>
    </Root>
  );
}

export { Stage };
