import { useParams } from "@tanstack/react-router";

import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { TaskInSpace } from "~/components/app-shell/other-space-page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { WorkTitle } from "~/components/work-title";
import {
  OffWork,
  WorkLine,
  WorkSwitch,
} from "~/features/task-work/components/work-switch";
import { MESSAGES } from "~/lib/messages";

export function TaskWorkContainer({ shell }: { shell: React.ReactNode }) {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/work",
    select: (params) => params.taskId,
  });
  return (
    <TaskInSpace taskId={taskId}>
      <TaskWork shell={shell} />
    </TaskInSpace>
  );
}

function TaskWork({ shell }: { shell: React.ReactNode }) {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/work",
    select: (params) => params.taskId,
  });
  const taskList = useTaskList();
  if (taskList.data === undefined) {
    return taskList.isError ? (
      <WorkLine>{MESSAGES["TASKS.NOT_LOADED"].text}</WorkLine>
    ) : (
      <LoadingIndicator />
    );
  }
  const task = taskList.data.tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined) {
    return <NotFound />;
  }
  return (
    <>
      <HeaderPortal slot="title">
        <WorkTitle taskId={task.id} title={task.title} last />
      </HeaderPortal>
      <WorkSwitch task={task} off={<OffWork task={task} />} ready={shell} />
    </>
  );
}
