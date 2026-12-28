import type { FlowDetail, LaunchFrom } from "@repo/sdk";

import { useAgentsNamed } from "~/api/agent.queries";
import { useStartLike } from "~/features/new-task/hooks/use-start-like";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { useDefaultChoice } from "~/hooks/use-default-choice";
import { useNewTaskLabels } from "~/hooks/use-new-task-labels";
import { type FlowFill, filledOf } from "~/lib/flow-form";
import { launchFromOf } from "~/lib/flow-launch-from";
import { launchPromptOf } from "~/lib/launch-ask";
import { newTaskOf } from "~/lib/new-task";
import { pickedBeside, takenKeys } from "~/lib/new-task-labels";
import type { NewTask } from "~/lib/task-cache";

type FlowStart = {
  agentsOf: (flow: FlowDetail | null) => readonly string[];
  chosen: ReturnType<typeof useTaskRepo>;
  offered: boolean;
  loading: boolean;
  startOf: (
    flow: FlowDetail,
    given: { from: LaunchFrom; fill: FlowFill },
  ) => NewTask | null;
};

export function useFlowStart(flowId: string): FlowStart {
  const chosen = useTaskRepo(flowId);
  const { repo, repos, preferences } = chosen;
  const byDefault = useDefaultChoice();
  const agentsNamed = useAgentsNamed();
  const labels = useNewTaskLabels(flowId);
  const like = useStartLike(flowId);
  const choice =
    like === null ? byDefault.choice : { ...like.choice, offered: true };
  const orgId =
    like === null
      ? (preferences.data?.currentOrganisation ?? null)
      : like.space;
  return {
    agentsOf: (flow) =>
      flow === null ? [] : (like?.agents ?? agentsNamed(flow.agents)),
    chosen,
    offered: choice?.offered !== false,
    loading: repos.isPending || preferences.isPending,
    startOf: (flow, { from, fill }) => {
      if (repo === null || choice?.offered !== true) {
        return null;
      }
      const text = flow.launchAsk === "text" ? fill.text.trim() : null;
      return newTaskOf(
        {
          prompt: launchPromptOf(flow.token, text),
          inputs: text === null ? filledOf(flow.inputs, fill.values) : null,
          from: launchFromOf(flow, from),
          flow,
          labels: pickedBeside(labels, takenKeys(flow)),
        },
        {
          repo,
          choice,
          orgId,
          agent: byDefault.id,
          stepsAgent: like?.stepsAgent ?? null,
        },
      );
    },
  };
}
