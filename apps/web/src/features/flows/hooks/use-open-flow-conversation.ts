import type { ChangeFlowInput, FlowConversationTask } from "@repo/sdk/task";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";

import {
  useAgentLaunchBlock,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { usePreferences } from "~/api/preference.queries";
import { useInFlight } from "~/hooks/use-in-flight";
import { startChoiceOf } from "~/lib/choices";
import { notifyFailure } from "~/lib/notify";

type ConversationIds = Pick<ChangeFlowInput, "id" | "session">;

type FlowConversationOpening = {
  ready: boolean;
  blocked: string | null;
  lock: ReturnType<typeof useInFlight>;
  open: (
    ask: (ids: ConversationIds) => Promise<FlowConversationTask>,
  ) => Promise<void>;
};

export function useOpenFlowConversation(): FlowConversationOpening {
  const navigate = useNavigate();
  const preferences = usePreferences();
  const models = useClaudeModels();
  const blocked = useAgentLaunchBlock();
  const lock = useInFlight();
  const choice = startChoiceOf(preferences.data, models.data);
  const ready = choice?.offered === true && blocked === null && !lock.inFlight;

  const open: FlowConversationOpening["open"] = async (ask) => {
    if (!ready || !lock.begin()) {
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
    await ask({ id, session })
      .then(({ flowId }) =>
        navigate({
          to: "/flows/$flowId/edit",
          params: { flowId },
          search: { conversation: id },
        }),
      )
      .catch((error: unknown) => {
        notifyFailure(error, "TASK.NOT_CREATED");
      });
    lock.end();
  };
  return { ready, blocked, lock, open };
}
