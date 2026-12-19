import type { ActivityFlow, SessionStatus, TaskActivity } from "@repo/sdk";
import { SquareTerminal, Workflow } from "lucide-react";

import { StatusDot, StatusGlyph } from "~/components/status-glyph";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { statusLook, stepPlace } from "~/lib/run-status";

type CardActivityProps = { activity: TaskActivity };

const SESSION_COUNTS: readonly {
  status: Exclude<SessionStatus, "idle">;
  word: string;
  count: (activity: TaskActivity) => number;
}[] = [
  { status: "failed", word: "failed", count: ({ failed }) => failed },
  {
    status: "needs-input",
    word: "needs input",
    count: ({ needsInput }) => needsInput,
  },
  { status: "unread", word: "unread", count: ({ unread }) => unread },
  { status: "working", word: "working", count: ({ working }) => working },
];

function stateOf({ status, step, round }: ActivityFlow): string {
  if (status === "success") return "done";
  const look = statusLook(status);
  const label = look.label.toLocaleLowerCase("en");
  if (look.stopped) {
    return step === null ? label : `${step} ${label}`;
  }
  const said =
    status === "waiting"
      ? "waiting for input"
      : status === "suspended"
        ? label
        : round > 0
          ? `round ${formatCount(round)}`
          : null;
  return [step, said].filter((part) => part !== null).join(" · ");
}

function StepDots({ flow }: { flow: ActivityFlow }) {
  const current = flow.status === "success" ? null : flow.index;
  return (
    <span
      role="img"
      aria-label={stepPlace(flow.index, flow.count)}
      className="ml-auto flex shrink-0 items-center gap-0.5 pl-2"
    >
      {Array.from({ length: flow.count }, (_, index) =>
        index === current ? (
          <StatusDot
            key={index}
            data-testid="step-dot"
            tone={statusLook(flow.status).current}
            className="size-1"
          />
        ) : (
          <span
            key={index}
            data-testid="step-dot"
            className={cn(
              "size-1 rounded-full",
              index < flow.index
                ? "bg-muted-foreground/60"
                : "bg-muted-foreground/25",
            )}
          />
        ),
      )}
    </span>
  );
}

function FlowLine({ flow }: { flow: ActivityFlow }) {
  return (
    <>
      <StatusGlyph status={statusLook(flow.status).glyph} />
      <Workflow aria-hidden="true" className="size-3 shrink-0" />
      {flow.name === null ? (
        <span className="min-w-0 truncate">A personal flow</span>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-mono text-foreground">
            /{flow.name}
          </span>
          <span className="min-w-0 truncate">{stateOf(flow)}</span>
        </span>
      )}
      <StepDots flow={flow} />
    </>
  );
}

function SessionsLine({ activity }: { activity: TaskActivity }) {
  const shown = SESSION_COUNTS.find(({ count }) => count(activity) > 0);
  const sessions = `${formatCount(activity.sessions)} ${activity.sessions === 1 ? "session" : "sessions"}`;
  return (
    <>
      <StatusGlyph status={shown?.status ?? "idle"} />
      <SquareTerminal aria-hidden="true" className="size-3 shrink-0" />
      <span className="min-w-0 truncate">
        {shown === undefined
          ? sessions
          : `${sessions} · ${formatCount(shown.count(activity))} ${shown.word}`}
      </span>
    </>
  );
}

export function CardActivity({ activity }: CardActivityProps) {
  if (activity.flow === null && activity.sessions === 0) {
    return null;
  }
  return (
    <span
      data-testid="card-activity"
      className="flex items-center gap-1.5 border-t pt-2 text-detail-muted"
    >
      {activity.flow === null ? (
        <SessionsLine activity={activity} />
      ) : (
        <FlowLine flow={activity.flow} />
      )}
    </span>
  );
}
