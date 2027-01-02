import type { AutomationAgent, PermissionMode } from "@repo/sdk";
import { keptChoiceOf, type StartPreferences } from "@repo/sdk/start-choice";

import {
  useAgentLookups,
  useAgentModels,
  useDefaultAgent,
} from "~/api/agent.queries";
import { usePreferences } from "~/api/preference.queries";
import type { ChosenInMenus } from "~/components/agent-menus/agent-menus";
import { agentCan, type ChoosingAgent, UNREAD_AGENT } from "~/lib/agents";
import { messageOf } from "~/lib/messages";

export type AutomationAgentChoice = {
  chosen: ChosenInMenus;
  problem: string | null;
};

type Kept = {
  agent: AutomationAgent | null;
  cap: PermissionMode | null;
  onChange: (agent: AutomationAgent, cap?: PermissionMode) => void;
};

function agentWith(
  id: string,
  { model, effort, permissionMode, fastMode }: StartPreferences,
): AutomationAgent {
  return { id, model, effort, permissionMode, fastMode };
}

export function useAutomationAgent({
  agent: kept,
  cap,
  onChange,
}: Kept): AutomationAgentChoice | null {
  const lookups = useAgentLookups();
  const byDefault = useDefaultAgent();
  const preferences = usePreferences();
  const id = kept?.id ?? byDefault;
  const models = useAgentModels(id);
  const known = lookups.find(({ agent }) => agent.id === id) ?? null;
  const found = lookups
    .filter(
      ({ agent, lookup }) =>
        lookup.status === "found" && agentCan(agent, "steps"),
    )
    .map(({ agent }) => agent);
  const offersAnother = found.some((agent) => agent.id !== id);
  if (kept === null && !offersAnother && cap === null) {
    return null;
  }
  const preferred = (agent: ChoosingAgent): StartPreferences | null =>
    preferences.data === undefined
      ? null
      : keptChoiceOf(preferences.data, agent);
  const choice = kept ?? preferred(known?.agent ?? UNREAD_AGENT);
  const keep = (changed: Partial<StartPreferences>): void => {
    if (choice !== null) {
      onChange(agentWith(id, { ...choice, ...changed }));
    }
  };
  const isMissing =
    known === null ? lookups.length > 0 : known.lookup.status === "missing";
  return {
    chosen: {
      id,
      agent: known?.agent ?? null,
      offered: offersAnother ? found : [],
      fixed: false,
      kept:
        choice === null || cap === null
          ? choice
          : { ...choice, permissionMode: cap },
      effort: null,
      preferences,
      models,
      pick: (picked) => {
        const agent = found.find((one) => one.id === picked);
        const start = agent === undefined ? null : preferred(agent);
        if (start !== null) {
          onChange(agentWith(picked, start));
        }
      },
      change: (changed) => {
        if (changed.name !== "permissionMode" || cap === null) {
          keep({ [changed.name]: changed.value });
        } else if (choice !== null) {
          onChange(agentWith(id, choice), changed.value);
        }
      },
      chooseEffort: (effort) => {
        keep({ effort });
      },
    },
    problem: isMissing
      ? messageOf("AGENTS.MISSING", { agent: known?.agent.label ?? id }).text
      : null,
  };
}
