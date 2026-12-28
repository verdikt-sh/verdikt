import type { FilledInputs, LaunchFrom, StartBranch } from "@repo/sdk";
import type { StartPreferences } from "@repo/sdk/start-choice";
import { useNavigate } from "@tanstack/react-router";

import { useRepos } from "~/api/repo.queries";
import { useCreateTask } from "~/api/task.mutations";
import type { SessionArrival } from "~/features/new-task/lib/session-arrival";
import { useFlowFillActions } from "~/features/new-task/stores/flow-fills";
import { useNewTaskLabelActions } from "~/hooks/use-new-task-labels";
import type { FormValues } from "~/lib/flow-form";
import { orpc } from "~/lib/host";
import type { Space } from "~/lib/in-space";
import { type NewTaskFlow, newTaskOf } from "~/lib/new-task";
import { notifyFailure } from "~/lib/notify";

type InsteadStart = {
  flow: NewTaskFlow & { id: string };
  secrets: readonly string[] | null;
  prompt: string;
  inputs: FilledInputs;
  from: LaunchFrom;
  repoId: string | null;
  taskId: string | null;
  space: Space;
  choice: StartPreferences;
  agent: string;
  stepsAgent: string | null;
  agents: readonly string[];
  restore: () => void;
  onOpened: () => void;
  back: () => Promise<void>;
};

type FormOpening = {
  repoId: string;
  startRef: string | null;
  secrets: readonly string[];
};

function withoutSecrets(
  inputs: FilledInputs,
  secrets: readonly string[],
): FormValues {
  return Object.fromEntries(
    Object.entries(inputs ?? {}).filter(([name]) => !secrets.includes(name)),
  );
}

function branchAt(ref: string): StartBranch {
  return { ref, name: ref.replace(/^refs\/(?:heads|remotes)\//u, "") };
}

export function useNewTaskInstead(
  arrive: (arrival: SessionArrival) => void,
): (given: InsteadStart) => void {
  const repos = useRepos();
  const createTask = useCreateTask();
  const navigate = useNavigate();
  const fills = useFlowFillActions();
  const labels = useNewTaskLabelActions();
  const openForm = async (
    { flow, inputs, from, space, choice, onOpened, ...given }: InsteadStart,
    { repoId, startRef, secrets }: FormOpening,
  ): Promise<void> => {
    const like = given.taskId ?? repoId;
    fills.change(flow.id, {
      text: "",
      values: withoutSecrets(inputs, secrets),
      like: {
        taskId: like,
        repoId,
        branch: startRef === null ? null : branchAt(startRef),
        choice,
        stepsAgent: given.stepsAgent,
        agents: given.agents,
        space,
        secrets,
      },
    });
    labels.clear(flow.id);
    onOpened();
    await navigate({
      to: "/new-task",
      search: { flow: flow.id, from, repo: repoId, like },
    });
  };
  const startOf = async (given: InsteadStart): Promise<void> => {
    const { flow, repoId, taskId, space, prompt, inputs, from, choice } = given;
    const { agent, stepsAgent, agents, restore, back } = given;
    const repo = repos.data?.repos.find(({ id }) => id === repoId);
    if (repo === undefined) {
      restore();
      return;
    }
    const { startRef } =
      taskId === null
        ? { startRef: null }
        : await orpc.repo.taskStart.call({ repoId: repo.id, taskId });
    const { secrets } = given;
    if (secrets !== null) {
      await openForm(given, { repoId: repo.id, startRef, secrets });
      return;
    }
    const start = {
      ...newTaskOf(
        { prompt, from, flow, inputs, labels: [] },
        { repo, choice, orgId: space, agent, stepsAgent },
      ),
      startRef,
    };
    arrive({
      space: start.orgId,
      agents,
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
        stepsAgent,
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
