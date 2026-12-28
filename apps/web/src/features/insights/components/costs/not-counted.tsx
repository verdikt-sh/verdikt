import type { CostReport, NotKnown } from "@repo/sdk";
import { ChevronDown } from "lucide-react";

import { useTaskList } from "~/api/task.queries";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { CostTargetLink } from "~/features/insights/components/costs/cost-target-link";
import { formatCount } from "~/lib/format";
import { notKnownTexts } from "~/lib/not-known-text";

const SHOWN_AT_MOST = 5;

function missingText({ sessions, partly }: CostReport["uncounted"]): string {
  const counted = `${formatCount(sessions)} ${sessions === 1 ? "session" : "sessions"}`;
  const are = sessions === 1 ? "is" : "are";
  if (partly === 0) {
    return `${counted} ${are} missing from the total`;
  }
  return partly === sessions
    ? `${counted} ${are} not fully counted`
    : `${counted} ${are} missing or not fully counted`;
}

export function NotCounted({
  uncounted,
  notKnown,
}: {
  uncounted: CostReport["uncounted"];
  notKnown: readonly NotKnown[];
}) {
  if (uncounted.sessions === 0) {
    return null;
  }
  const tasks = [...Map.groupBy(notKnown, ({ taskId }) => taskId)];
  const left = tasks.length - SHOWN_AT_MOST;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="inline-link" size="inline">
          <span className="text-item-detail-muted">
            {missingText(uncounted)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="ml-1 size-3 text-muted-foreground"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" size="default">
        <ul className="flex flex-col gap-3 p-1">
          {tasks.slice(0, SHOWN_AT_MOST).map(([taskId, ofTask]) => (
            <li key={taskId} className="flex min-w-0 flex-col gap-0.5">
              <TaskName taskId={taskId} title={ofTask[0]?.taskTitle ?? ""} />
              {notKnownTexts(ofTask).map((text) => (
                <span key={text} className="text-item-detail-muted">
                  {text}
                </span>
              ))}
            </li>
          ))}
          {left > 0 && (
            <li className="text-item-detail-muted">
              {formatCount(left)} more {left === 1 ? "task" : "tasks"}
            </li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function TaskName({ taskId, title }: { taskId: string; title: string }) {
  const tasks = useTaskList().data?.tasks ?? [];
  return !tasks.some(({ id }) => id === taskId) ? (
    <span className="truncate text-item-title" title={title}>
      {title}
    </span>
  ) : (
    <Button
      asChild
      variant="inline-link"
      size="inline"
      className="max-w-full min-w-0 justify-start self-start"
    >
      <CostTargetLink
        place={{
          taskId,
          orgId: null,
          sessionId: null,
          runId: null,
          seq: null,
          opens: "own",
        }}
      >
        <span className="truncate text-item-title" title={title}>
          {title}
        </span>
      </CostTargetLink>
    </Button>
  );
}
