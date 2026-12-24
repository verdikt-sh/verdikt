import type { TaskRun } from "@repo/sdk";

import { cn } from "~/lib/cn";
import { runLook } from "~/lib/run-look";
import { stepPlace } from "~/lib/run-status";

function segmentTone(run: TaskRun, index: number): string {
  if (run.status === "success" || index < run.stepIndex) {
    return "bg-muted-foreground/60";
  }
  if (index > run.stepIndex) return "bg-muted-foreground/25";
  return runLook(run).current === "danger"
    ? "bg-destructive"
    : "bg-muted-foreground/60";
}

export function RunSegments({ run }: { run: TaskRun }) {
  return (
    <span
      role="img"
      aria-label={stepPlace(run.stepIndex, run.stepCount)}
      className="hidden shrink-0 items-center gap-1 @2xl:flex"
    >
      {Array.from({ length: run.stepCount }, (_, index) => (
        <span
          key={index}
          data-testid="run-segment"
          className={cn("h-1 w-5 rounded-full", segmentTone(run, index))}
        />
      ))}
    </span>
  );
}
