import { keptChoiceOf } from "@repo/sdk/start-choice";
import type { ChangeFlowInput } from "@repo/sdk/task";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import { useAgentModels } from "~/api/agent.queries";
import { usePreferences } from "~/api/preference.queries";
import { useInFlight } from "~/hooks/use-in-flight";
import { useWritingAgent, type WritingAgent } from "~/hooks/use-writing-agent";
import { UNREAD_AGENT } from "~/lib/agents";
import { startChoiceOf } from "~/lib/choices";
import { notifyFailure } from "~/lib/notify";

type ConversationIds = Pick<ChangeFlowInput, "id" | "session">;

type ConversationOpening = {
  ready: boolean;
  writing: WritingAgent;
  lock: ReturnType<typeof useInFlight>;
  open: (askAndShow: (ids: ConversationIds) => Promise<void>) => Promise<void>;
};

export function useOpenConversation(): ConversationOpening {
  const preferences = usePreferences();
  const writing = useWritingAgent();
  const { agent } = writing;
  const models = useAgentModels(agent?.id ?? UNREAD_AGENT.id);
  const lock = useInFlight();
  const kept =
    preferences.data === undefined || agent === null
      ? undefined
      : keptChoiceOf(preferences.data, agent);
  const choice = startChoiceOf(kept, models.data);
  const ready = choice?.offered === true && !lock.inFlight;

  const open: ConversationOpening["open"] = async (askAndShow) => {
    if (!ready || agent === null || !lock.begin()) {
      return;
    }
    const session = {
      id: createUuidV7(),
      agent: agent.id,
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
  return { ready, writing, lock, open };
}
