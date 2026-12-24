import type { ReactNode } from "react";

import { ShowMore } from "~/components/show-more";
import { useFold } from "~/hooks/use-fold";
import { cn } from "~/lib/cn";

type LongTextProps = { children: ReactNode; className?: string };

export function LongText({ children, className }: LongTextProps) {
  const { setElement, unfolded, overflows, toggle } = useFold();
  return (
    <div className="flex min-w-0 flex-col items-start">
      <p
        ref={setElement}
        className={cn(
          "max-w-full wrap-anywhere whitespace-pre-line",
          !unfolded && "line-clamp-2",
          className,
        )}
      >
        {children}
      </p>
      {overflows && (
        <span className="-ml-2">
          <ShowMore unfolded={unfolded} onToggle={toggle} />
        </span>
      )}
    </div>
  );
}
