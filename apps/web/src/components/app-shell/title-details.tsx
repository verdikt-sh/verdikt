import type { Session, TaskCost } from "@repo/sdk";
import type { ArchivedTaskView } from "@repo/sdk/archive";
import { Link } from "@tanstack/react-router";

import { useAgentCan } from "~/api/agent.queries";
import { useTaskCost } from "~/api/cost.queries";
import {
  type TaskLabelsRead,
  useArchivedTaskLabels,
  useTaskLabelsRead,
} from "~/api/label.queries";
import { useTaskList } from "~/api/task.queries";
import { TaskLabelList } from "~/components/app-shell/task-label-list";
import { CostAmount } from "~/components/cost-amount";
import { MESSAGES } from "~/lib/messages";
import { notKnownTexts } from "~/lib/not-known-text";
import { isNothing } from "~/lib/task-amount";

function labelsLineOf({ state, task }: TaskLabelsRead) {
  if (state === "failed") {
    return (
      <p className="text-body-muted">{MESSAGES["LABELS.NOT_LOADED"].text}</p>
    );
  }
  return task !== null && (task.editable || task.labels.length > 0) ? (
    <TaskLabelList key={task.taskId} task={task} />
  ) : null;
}

function CostLink({
  taskId,
  cost: { total },
}: {
  taskId: string;
  cost: TaskCost;
}) {
  return (
    <Link
      to="/insights"
      search={{
        tab: "costs",
        by: "session",
        date: "all",
        where: [{ by: "task", in: [taskId] }],
      }}
      title="Open in Costs"
      className="-mx-1.5 ml-auto flex h-7 shrink-0 items-center gap-3 rounded-md px-1.5 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <span className="text-muted-foreground">Cost</span>
      {isNothing(total) ? (
        <span className="text-muted-foreground">Nothing yet</span>
      ) : (
        <CostAmount amount={total} />
      )}
    </Link>
  );
}

function useShownCost(
  taskId: string,
  sessions: Pick<Session, "agent">[] | undefined,
): TaskCost | null {
  const cost = useTaskCost(taskId);
  const agentHas = useAgentCan();
  const isRead =
    sessions === undefined ||
    sessions.length === 0 ||
    sessions.some(({ agent }) => agentHas(agent, "cost"));
  return cost === null || (isNothing(cost.total) && !isRead) ? null : cost;
}

function Details({
  taskId,
  labels,
  sessions,
}: {
  taskId: string;
  labels: TaskLabelsRead;
  sessions: Pick<Session, "agent">[] | undefined;
}) {
  const line = labelsLineOf(labels);
  const cost = useShownCost(taskId, sessions);
  return line === null && cost === null ? null : (
    <section aria-label="Details" className="mt-3 flex flex-col gap-1.5">
      <div className="flex min-h-7 items-start justify-between gap-4">
        {line !== null && (
          <div className="flex min-h-7 min-w-0 items-center">{line}</div>
        )}
        {cost !== null && <CostLink taskId={taskId} cost={cost} />}
      </div>
      {notKnownTexts(cost?.total.notKnown ?? []).map((why) => (
        <p key={why} className="text-note-muted">
          {why}
        </p>
      ))}
    </section>
  );
}

export function TitleDetails({ taskId }: { taskId: string }) {
  const task = useTaskList().data?.tasks.find(({ id }) => id === taskId);
  return (
    <Details
      taskId={taskId}
      labels={useTaskLabelsRead(taskId)}
      sessions={task?.sessions}
    />
  );
}

export function ArchivedTitleDetails({
  task,
}: {
  task: Pick<ArchivedTaskView, "id" | "orgId" | "sessions">;
}) {
  return (
    <Details
      taskId={task.id}
      labels={useArchivedTaskLabels(task)}
      sessions={task.sessions}
    />
  );
}
