import type { Agent, AgentModels } from "@repo/sdk";
import {
  keptChoiceOf,
  type StartChoice,
  type StartPreferences,
} from "@repo/sdk/start-choice";

import { useAgent, useAgentModels, useDefaultAgent } from "~/api/agent.queries";
import { usePreferences } from "~/api/preference.queries";
import { UNREAD_AGENT } from "~/lib/agents";
import { startChoiceOf } from "~/lib/choices";

export type DefaultChoice = {
  id: string;
  agent: Agent | null;
  kept: StartPreferences | undefined;
  models: AgentModels | undefined;
  choice: StartChoice | null;
};

export function useDefaultChoice(): DefaultChoice {
  const id = useDefaultAgent();
  const agent = useAgent(id);
  const preferences = usePreferences().data;
  const models = useAgentModels(id).data;
  const kept =
    preferences === undefined
      ? undefined
      : keptChoiceOf(preferences, agent ?? UNREAD_AGENT);
  return { id, agent, kept, models, choice: startChoiceOf(kept, models) };
}
