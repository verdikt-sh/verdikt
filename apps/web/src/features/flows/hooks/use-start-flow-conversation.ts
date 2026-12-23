import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";

import {
  useAgentLaunchBlock,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { usePreferences } from "~/api/preference.queries";
import { useChangeFlow } from "~/api/task.mutations";
import { useInFlight } from "~/hooks/use-in-flight";
import { startChoiceOf } from "~/lib/choices";
import { notifyFailure } from "~/lib/notify";

type FlowConversationStart = {
  ready: boolean;
  blocked: string | null;
  start: (request: string) => void;
};

export function useStartFlowConversation(
  flowId: string,
): FlowConversationStart {
  const navigate = useNavigate();
  const preferences = usePreferences();
  const models = useClaudeModels();
  const blocked = useAgentLaunchBlock();
  const change = useChangeFlow();
  const { inFlight, begin, end } = useInFlight();
  const choice = startChoiceOf(preferences.data, models.data);
  const ready = choice?.offered === true && blocked === null && !inFlight;

  const start = (request: string): void => {
    if (!ready || !begin()) {
      return;
    }
    const id = createUuidV7();
    const session = {
      id: createUuidV7(),
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    change.mutate(
      { id, flowId, request, session },
      {
        onSuccess: () => {
          void navigate({
            to: "/flows/$flowId/edit",
            params: { flowId },
            search: { conversation: id },
          });
        },
        onError: (error) => {
          notifyFailure(error, "TASK.NOT_CREATED");
        },
        onSettled: end,
      },
    );
  };
  return { ready, blocked, start };
}
