import { useMatches, useParams } from "@tanstack/react-router";

import { useIsPickedUpTask } from "~/api/task.queries";

function useOnMemberTask(): boolean {
  return useMatches({
    select: (matches) => matches.at(-1)?.staticData.memberTask === true,
  });
}

export function useOnMemberDocuments(): boolean | null {
  const onMemberTask = useOnMemberTask();
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const pickedUp = useIsPickedUpTask(taskId);
  if (onMemberTask) {
    return true;
  }
  return taskId === null ? false : pickedUp;
}

export function useOwnTaskId(): string | null {
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  return useOnMemberTask() ? null : taskId;
}
