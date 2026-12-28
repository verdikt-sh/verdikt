import type { Preferences, SetPreferenceInput } from "@repo/sdk";
import type { StartPreferences } from "@repo/sdk/start-choice";

import type { ChoosingAgent } from "~/lib/agents";

type OneOf<Values> = {
  [Name in keyof Values]: { name: Name; value: Values[Name] };
}[keyof Values];

export type ChoiceChange = OneOf<StartPreferences>;

const FIRST_EFFORT = "high";

const FIRST_CHOICE = {
  model: "default",
  effort: null,
  permissionMode: "own",
  fastMode: false,
} as const;

export function keptChoiceOf(
  preferences: Preferences,
  agent: ChoosingAgent,
): StartPreferences {
  if (agent.startsByDefault) {
    return preferences;
  }
  const kept = preferences.agentChoices[agent.id] ?? FIRST_CHOICE;
  return { ...kept, effort: kept.effort ?? FIRST_EFFORT };
}

export function choiceSettingOf(
  preferences: Preferences,
  { agent, change }: { agent: ChoosingAgent; change: ChoiceChange },
): SetPreferenceInput {
  if (agent.startsByDefault) {
    return change;
  }
  return {
    name: "agentChoices",
    value: {
      ...preferences.agentChoices,
      [agent.id]: {
        ...(preferences.agentChoices[agent.id] ?? FIRST_CHOICE),
        [change.name]: change.value,
      },
    },
  };
}
