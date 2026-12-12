import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";

type ShareBarProps = {
  count: number;
  most: number;
  format?: (count: number) => string;
};

const LONGEST_PERCENT = 60;

export function ShareBar({ count, most, format = formatCount }: ShareBarProps) {
  const percent = most === 0 ? 0 : (count / most) * LONGEST_PERCENT;
  return (
    <div className="flex items-center gap-2">
      <svg
        aria-hidden="true"
        width={`${String(percent)}%`}
        className={cn(
          "hidden h-2 shrink-0 fill-primary @xs:block",
          count > 0 && "min-w-0.5",
        )}
      >
        <rect width="100%" height="100%" rx="3" />
      </svg>
      <span className="tabular-nums">{format(count)}</span>
    </div>
  );
}
