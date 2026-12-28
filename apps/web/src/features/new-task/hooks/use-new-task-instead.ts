import type { FilledInputs, FlowSummary, LaunchFrom } from "@repo/sdk";
import type { StartChoice } from "@repo/sdk/start-choice";

import { useRepos } from "~/api/repo.queries";
import { useCreateTask } from "~/api/task.mutations";
import type { SessionArrival } from "~/features/new-task/lib/session-arrival";
import { orpc } from "~/lib/host";
import type { Space } from "~/lib/in-space";
import { newTaskOf } from "~/lib/new-task";
import { notifyFailure } from "~/lib/notify";

type InsteadStart = {
  flow: FlowSummary;
  prompt: string;
  inputs: FilledInputs;
  from: LaunchFrom;
  repoId: string | null;
  taskId: string | null;
  space: Space;
  choice: StartChoice;
  agent: string;
  restore: () => void;
  back: () => Promise<void>;
};

export function useNewTaskInstead(
  arrive: (arrival: SessionArrival) => void,
): (given: InsteadStart) => void {
  const repos = useRepos();
  const createTask = useCreateTask();
  const startOf = async (given: InsteadStart): Promise<void> => {
    const { flow, repoId, taskId, space, prompt, inputs, from, choice } = given;
    const { agent, restore, back } = given;
    const repo = repos.data?.repos.find(({ id }) => id === repoId);
    if (repo === undefined) {
      restore();
      return;
    }
    const { startRef } =
      taskId === null
        ? { startRef: null }
        : await orpc.repo.taskStart.call({ repoId: repo.id, taskId });
    const start = {
      ...newTaskOf(
        { prompt, from, flow, inputs, labels: [] },
        { repo, choice, orgId: space, agent },
      ),
      startRef,
    };
    arrive({
      space: start.orgId,
      agent,
      at: { taskId: start.id, sessionId: start.session.id },
      flowWaitsOn: "task-page",
      asks: {
        repoId: repo.id,
        prompt,
        inputs,
        from,
        startRef,
        taskId: null,
        agent,
        model: choice.model,
        effort: choice.effort,
        permissionMode: choice.permissionMode,
        fastMode: choice.fastMode,
      },
      send: (answers) => createTask.mutateAsync({ ...start, ...answers }),
      refused: {
        code: "TASK.NOT_CREATED",
        restore,
        back,
      },
    });
  };
  return (given) => {
    startOf(given).catch((error: unknown) => {
      given.restore();
      notifyFailure(error, "TASK.NOT_CREATED");
    });
  };
}
