import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";

import { useTaskList } from "~/api/task.queries";
import { useNewTaskInstead } from "~/features/new-task/hooks/use-new-task-instead";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import {
  type NewTaskRequest,
  useNewTaskRequestActions,
} from "~/hooks/use-new-task-request";
import { TASK_AGENT } from "~/lib/agents";

export function StartInNewTask({
  request: { taskId, flowId, token, start },
}: {
  request: NewTaskRequest;
}) {
  const navigate = useNavigate();
  const { close } = useNewTaskRequestActions();
  const { arrive, dialog } = useSessionArrival();
  const tasks = useTaskList().data?.tasks ?? [];
  const begun = useRef(false);
  const startNewTask = useNewTaskInstead((arrival) => {
    arrive({
      ...arrival,
      send: async (answers) => {
        const sent = await arrival.send(answers);
        close();
        return sent;
      },
    });
  });
  const begin = useEffectEvent((): void => {
    const { repoId, prompt, inputs, from, choices, onCheckout, secrets } =
      start;
    startNewTask({
      flow: { id: flowId, token, inputs: [], onCheckout },
      secrets: secrets.length === 0 ? null : secrets,
      repoId,
      taskId,
      space: tasks.find(({ id }) => id === taskId)?.orgId ?? null,
      prompt,
      inputs,
      from,
      choice: choices,
      agent: TASK_AGENT,
      agents: start.agents,
      stepsAgent: start.stepsAgent,
      restore: close,
      onOpened: close,
      back: () =>
        navigate({ to: "/tasks/$taskId", params: { taskId }, replace: true }),
    });
  });
  useEffect(() => {
    if (!begun.current) {
      begun.current = true;
      begin();
    }
  }, []);
  return dialog;
}
