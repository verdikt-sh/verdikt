import type { FlowDetail, LaunchFrom } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { filledOf } from "~/features/new-task/lib/flow-form";
import type { FlowFill } from "~/features/new-task/stores/flow-fills";
import { startChoiceOf } from "~/lib/choices";
import { launchFromOf } from "~/lib/flow-launch-from";
import { launchAskOf } from "~/lib/launch-ask";
import type { NewTask } from "~/lib/task-cache";

type FlowStart = {
  chosen: ReturnType<typeof useTaskRepo>;
  offered: boolean;
  startOf: (
    flow: FlowDetail,
    given: { from: LaunchFrom; fill: FlowFill },
  ) => NewTask | null;
};

export function useFlowStart(flowId: string): FlowStart {
  const chosen = useTaskRepo(flowId);
  const { repo, preferences } = chosen;
  const models = useClaudeModels();
  const choice = startChoiceOf(preferences.data, models.data);
  return {
    chosen,
    offered: choice?.offered !== false,
    startOf: (flow, { from, fill }) => {
      if (repo === null || choice?.offered !== true) {
        return null;
      }
      const text = launchAskOf(flow) === "text" ? fill.text.trim() : null;
      return {
        id: createUuidV7(),
        prompt: text === null ? flow.token : `${flow.token} ${text}`,
        inputs: text === null ? filledOf(flow.inputs, fill.values) : null,
        from: launchFromOf(flow, from),
        repoId: repo.id,
        repoName: repo.name,
        orgId: preferences.data?.currentOrganisation ?? null,
        session: {
          id: createUuidV7(),
          model: choice.model,
          effort: choice.effort,
          permissionMode: choice.permissionMode,
          fastMode: choice.fastMode,
        },
      };
    },
  };
}
