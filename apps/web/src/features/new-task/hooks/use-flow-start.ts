import type { FlowDetail, LaunchFrom } from "@repo/sdk";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { filledOf } from "~/features/new-task/lib/flow-form";
import type { FlowFill } from "~/features/new-task/stores/flow-fills";
import { startChoiceOf } from "~/lib/choices";
import { launchFromOf } from "~/lib/flow-launch-from";
import { launchAskOf } from "~/lib/launch-ask";
import { newTaskOf } from "~/lib/new-task";
import type { NewTask } from "~/lib/task-cache";

type FlowStart = {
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
  const models = useClaudeModels();
  const choice = startChoiceOf(preferences.data, models.data);
  return {
    chosen,
    offered: choice?.offered !== false,
    loading: repos.isPending || preferences.isPending,
    startOf: (flow, { from, fill }) => {
      if (repo === null || choice?.offered !== true) {
        return null;
      }
      const text = launchAskOf(flow) === "text" ? fill.text.trim() : null;
      return newTaskOf(
        {
          prompt: text === null ? flow.token : `${flow.token} ${text}`,
          inputs: text === null ? filledOf(flow.inputs, fill.values) : null,
          from: launchFromOf(flow, from),
        },
        { repo, choice, orgId: preferences.data?.currentOrganisation ?? null },
      );
    },
  };
}
