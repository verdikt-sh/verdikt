import type { ActivityFlow, TaskActivity } from "@repo/sdk";
import { SquareTerminal, Workflow } from "lucide-react";

import { RunGlyph } from "~/components/run-glyph";
import { StatusDot, StatusGlyph } from "~/components/status-glyph";
import { showsActivity } from "~/features/board/lib/card-activity";
import { cn } from "~/lib/cn";
import { stepPlace } from "~/lib/run-status";
import {
  flowLook,
  flowStateParts,
  PERSONAL_FLOW,
  sessionsShownOf,
} from "~/lib/task-activity";

type CardActivityProps = { activity: TaskActivity };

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
            tone={flowLook(flow).current}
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

function FlowName({ name, flow }: { name: string; flow: ActivityFlow }) {
  const { step, said } = flowStateParts(flow);
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="mr-0.5 min-w-8 truncate font-mono text-foreground">
        /{name}
      </span>
      {step !== null && (
        <>
          <span className="min-w-0 shrink-9999 truncate">{step}</span>{" "}
        </>
      )}
      {said !== null && <span className="shrink-0">{said}</span>}
    </span>
  );
}

function FlowLine({ flow }: { flow: ActivityFlow }) {
  const look = flowLook(flow);
  return (
    <>
      {look.glyph === "paused" ? (
        <RunGlyph look={look} />
      ) : (
        <StatusGlyph status={look.glyph} />
      )}
      <Workflow aria-hidden="true" className="size-3 shrink-0" />
      {flow.name === null ? (
        <span className="min-w-0 truncate">{PERSONAL_FLOW}</span>
      ) : (
        <FlowName name={flow.name} flow={flow} />
      )}
      <StepDots flow={flow} />
    </>
  );
}

function SessionsLine({ activity }: { activity: TaskActivity }) {
  const { status, text } = sessionsShownOf(activity);
  return (
    <>
      <StatusGlyph status={status} />
      <SquareTerminal aria-hidden="true" className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{text}</span>
    </>
  );
}

export function CardActivity({ activity }: CardActivityProps) {
  if (!showsActivity(activity)) {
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
