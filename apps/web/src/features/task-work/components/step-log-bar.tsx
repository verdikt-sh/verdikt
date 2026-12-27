import { LoaderCircle, Lock } from "lucide-react";
import { useEffect, useState } from "react";

import { Banner } from "~/components/ui/banner";
import { formatDuration } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

type StepLogBarProps = {
  ended: string | null;
  startedAt: string | null;
  endedAt: string | null;
};

const TICK_MS = 1000;

function durationBetween(from: string, to: number): string {
  return formatDuration(to - Date.parse(from));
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

function StepAside({ ended, startedAt, endedAt }: StepLogBarProps) {
  const now = useNow(ended === null);
  if (ended === null) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        <LoaderCircle
          aria-hidden="true"
          className="size-3.5 animate-spin motion-reduce:animate-pulse!"
        />
        {startedAt === null
          ? "running"
          : `running · ${durationBetween(startedAt, now)}`}
      </span>
    );
  }
  return (
    <span className="shrink-0 text-muted-foreground">
      {startedAt === null
        ? ended
        : `${ended} · ${durationBetween(startedAt, Date.parse(endedAt ?? startedAt))}`}
    </span>
  );
}

export function StepLogBar(props: StepLogBarProps) {
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={<Lock aria-hidden="true" className="size-4" />}
      title={MESSAGES["FLOW_STEP.READ_ONLY"].text}
      aside={<StepAside {...props} />}
    />
  );
}
