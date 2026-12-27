import type { ChangeFlowInput } from "@repo/sdk/task";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import {
  useAgentLaunchBlock,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { usePreferences } from "~/api/preference.queries";
import { useInFlight } from "~/hooks/use-in-flight";
import { startChoiceOf } from "~/lib/choices";
import { notifyFailure } from "~/lib/notify";

type ConversationIds = Pick<ChangeFlowInput, "id" | "session">;

type ConversationOpening = {
  ready: boolean;
  blocked: string | null;
  lock: ReturnType<typeof useInFlight>;
  open: (askAndShow: (ids: ConversationIds) => Promise<void>) => Promise<void>;
};

export function useOpenConversation(): ConversationOpening {
  const preferences = usePreferences();
  const models = useClaudeModels();
  const blocked = useAgentLaunchBlock();
  const lock = useInFlight();
  const choice = startChoiceOf(preferences.data, models.data);
  const ready = choice?.offered === true && blocked === null && !lock.inFlight;

  const open: ConversationOpening["open"] = async (askAndShow) => {
    if (!ready || !lock.begin()) {
      return;
    }
    const session = {
      id: createUuidV7(),
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    await askAndShow({ id: createUuidV7(), session }).catch(
      (error: unknown) => {
        notifyFailure(error, "TASK.NOT_CREATED");
      },
    );
    lock.end();
  };
  return { ready, blocked, lock, open };
}
