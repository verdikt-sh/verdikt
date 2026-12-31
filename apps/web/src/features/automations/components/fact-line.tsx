import type { ReactElement, ReactNode } from "react";

type FactLineProps = { facts: readonly ReactElement[]; action?: ReactNode };

export function FactLine({ facts, action }: FactLineProps) {
  return (
    <div className="-ml-1 overflow-x-clip pl-1">
      <div className="flex min-h-5 flex-wrap items-center gap-x-5 gap-y-1 text-row-muted">
        {facts.map((fact) => (
          <span key={fact.key} className="relative tabular-nums">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 -left-3 select-none"
            >
              ·
            </span>{" "}
            {fact}
          </span>
        ))}
        {action}
      </div>
    </div>
  );
}
