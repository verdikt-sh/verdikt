import type { StepScriptRun } from "@repo/sdk";
import { LoaderCircle, Lock } from "lucide-react";
import { useEffect, useState } from "react";

import { Banner } from "~/components/ui/banner";
import { formatDuration } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const TICK_MS = 1000;

function durationBetween(from: string, to: number): string {
  return formatDuration(to - Date.parse(from));
}

function endingWord(step: StepScriptRun): string {
  switch (step.ending) {
    case "code":
      return step.exitCode === null
        ? "did not start"
        : `exit ${String(step.exitCode)}`;
    case "signal":
      return step.signal ?? "signal";
    case "timeout":
      return "timed out";
    case "changed":
      return "changed";
    case "untrusted":
      return "not trusted";
    case "worktree-failed":
      return "no worktree";
    case "interrupted":
      return "interrupted";
    case "budget":
      return MESSAGES["FLOW_STEP.BUDGET_REACHED"].text;
    case "stopped":
    case null:
      return "stopped";
  }
}

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [running]);
  return now;
}

function StepAside({ step }: { step: StepScriptRun }) {
  const running = step.status === "running";
  const now = useNow(running);
  if (running) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        <LoaderCircle
          aria-hidden="true"
          className="size-3.5 animate-spin motion-reduce:animate-pulse!"
        />
        running · {durationBetween(step.startedAt, now)}
      </span>
    );
  }
  const endedAt =
    step.endedAt === null
      ? Date.parse(step.startedAt)
      : Date.parse(step.endedAt);
  return (
    <span className="shrink-0 text-muted-foreground">
      {endingWord(step)} · {durationBetween(step.startedAt, endedAt)}
    </span>
  );
}

export function StepLogBar({ step }: { step: StepScriptRun }) {
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={<Lock aria-hidden="true" className="size-4" />}
      title={MESSAGES["FLOW_STEP.READ_ONLY"].text}
      aside={<StepAside step={step} />}
    />
  );
}
