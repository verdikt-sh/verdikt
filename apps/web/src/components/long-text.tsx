import type { ReactNode } from "react";

import { ShowMore } from "~/components/show-more";
import { useFold } from "~/hooks/use-fold";
import { cn } from "~/lib/cn";

const FOLDED = { 2: "line-clamp-2", 6: "line-clamp-6" } as const;

type LongTextProps = {
  children: ReactNode;
  className?: string;
  lines?: keyof typeof FOLDED;
};

export function LongText({ children, className, lines = 2 }: LongTextProps) {
  const { setElement, unfolded, overflows, toggle } = useFold();
  return (
    <div className="flex min-w-0 flex-col items-start">
      <p
        ref={setElement}
        className={cn(
          "max-w-full wrap-anywhere whitespace-pre-line",
          !unfolded && FOLDED[lines],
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
