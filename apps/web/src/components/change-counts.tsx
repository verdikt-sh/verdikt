import { cn } from "~/lib/cn";
import { formatChange } from "~/lib/format";

export function ChangeCounts({
  added,
  removed,
  className,
}: {
  added: number;
  removed: number;
  className?: string;
}) {
  return (
    <span className={cn("shrink-0 text-detail tabular-nums", className)}>
      <span className="text-diff-added-foreground">{formatChange(added)}</span>{" "}
      <span className="text-diff-removed-foreground">
        {formatChange(-removed)}
      </span>
    </span>
  );
}
