import { cn } from "~/lib/cn";
import { type RunLook, stepPlace } from "~/lib/run-status";

type RunSegmentsProps = {
  index: number;
  count: number;
  done: boolean;
  look: RunLook;
};

function segmentTone(
  { index: current, done, look }: RunSegmentsProps,
  index: number,
): string {
  if (done || index < current) {
    return "bg-muted-foreground/60";
  }
  if (index > current) return "bg-muted-foreground/25";
  return look.current === "danger"
    ? "bg-destructive"
    : "bg-muted-foreground/60";
}

export function RunSegments(props: RunSegmentsProps) {
  const { index: current, count } = props;
  return (
    <span
      role="img"
      aria-label={stepPlace(current, count)}
      className="flex max-w-full shrink-0 items-center gap-1"
    >
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          data-testid="run-segment"
          className={cn("h-1 w-5 rounded-full", segmentTone(props, index))}
        />
      ))}
    </span>
  );
}
