import type { ActivityFlow, TaskActivity } from "@repo/sdk";
import { SquareTerminal, Workflow } from "lucide-react";

import { RunGlyph } from "~/components/run-glyph";
import { RunSegments } from "~/features/task-view/components/run-segments";
import { cn } from "~/lib/cn";
import { failureClass, statusLook, stepPlace } from "~/lib/run-status";
import {
  flowStateOf,
  PERSONAL_FLOW,
  sessionsShownOf,
} from "~/lib/task-activity";

type MemberActivityProps = { activity: TaskActivity | null };

function placeOf(flow: ActivityFlow): string {
  if (flow.status === "success") return statusLook(flow.status).label;
  const state = flowStateOf(flow);
  const place = stepPlace(flow.index, flow.count);
  return state === "" ? place : `${state} · ${place}`;
}

function FlowPart({ flow }: { flow: ActivityFlow }) {
  const look = statusLook(flow.status);
  return (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <Workflow aria-hidden="true" className="size-3.5 shrink-0" />
        {flow.name === null ? (
          <span className="shrink-0">{PERSONAL_FLOW}</span>
        ) : (
          <span className="min-w-0 truncate font-mono">/{flow.name}</span>
        )}
      </span>
      <RunSegments
        index={flow.index}
        count={flow.count}
        done={flow.status === "success"}
        look={look}
      />
      <span className="flex min-w-0 items-center gap-2">
        <RunGlyph look={look} />
        <span
          className={cn(
            "min-w-0 truncate text-detail-muted",
            failureClass(look),
          )}
        >
          {placeOf(flow)}
        </span>
      </span>
    </>
  );
}

export function MemberActivity({ activity }: MemberActivityProps) {
  if (
    activity === null ||
    (activity.flow === null && activity.sessions === 0)
  ) {
    return null;
  }
  return (
    <section
      aria-label="Activity"
      className="mt-6 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-4 py-2 text-row"
    >
      {activity.flow !== null && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <FlowPart flow={activity.flow} />
        </span>
      )}
      {activity.sessions > 0 && (
        <span className="ml-auto flex shrink-0 items-center gap-2 text-detail-muted tabular-nums">
          <SquareTerminal aria-hidden="true" className="size-3.5" />
          {sessionsShownOf(activity).text}
        </span>
      )}
    </section>
  );
}
