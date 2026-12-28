import type { Agent, AgentCapability, Effort } from "@repo/sdk";
import type { StartChoice, StartPreferences } from "@repo/sdk/start-choice";

import {
  type LookedUpAgent,
  useAgentLaunchBlock,
  useAgentLookups,
  useAgentModels,
} from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import {
  type ChoiceChange,
  choiceSettingOf,
  keptChoiceOf,
} from "~/lib/agent-choices";
import {
  agentCan,
  type ChoosingAgent,
  TASK_AGENT,
  UNREAD_TASK_AGENT,
} from "~/lib/agents";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";

export type ChosenEffort = {
  effort: Effort | null;
  onEffort: (effort: Effort | null) => void;
};

export type AgentChoice = {
  id: string;
  agent: Agent | null;
  offered: readonly Agent[];
  fixed: boolean;
  problem: string | null;
  flowNote: string | null;
  listsSkills: boolean;
  kept: StartPreferences | null;
  choice: StartChoice | null;
  effort: Effort | null;
  preferences: ReturnType<typeof usePreferences>;
  models: ReturnType<typeof useAgentModels>;
  pick: (agent: string) => void;
  change: (change: ChoiceChange) => void;
  chooseEffort: (effort: Effort) => void;
};

type AskedOfAgent = { needs: AgentCapability; startsFlow: boolean };

function proposedAmong(able: readonly LookedUpAgent[]): string {
  return (
    able.find(({ lookup }) => lookup.status !== "missing")?.agent.id ??
    TASK_AGENT
  );
}

function choosingAmong(
  agents: readonly LookedUpAgent[],
  { id, asked }: { id: string; asked: string | null },
): ChoosingAgent | null {
  const agent = agents.find((one) => one.agent.id === id)?.agent;
  return agent ?? (asked === null ? UNREAD_TASK_AGENT : null);
}

function useProblem(
  { id, agent }: { id: string; agent: Agent | null },
  needs: AgentCapability,
): string | null {
  const missing = useAgentLaunchBlock(id);
  if (missing !== null || agent === null || agentCan(agent, needs)) {
    return missing;
  }
  return messageOf("AGENTS.NO_PICKED_UP_TASK", { agent: agent.label }).text;
}

function withAnother(
  problem: string | null,
  offersAnother: boolean,
): string | null {
  return problem !== null && offersAnother
    ? `${problem} ${MESSAGES["AGENTS.CHOOSE_ANOTHER"].text}`
    : problem;
}

export function useAgentChoice(
  { effort, onEffort }: ChosenEffort,
  { needs, startsFlow }: AskedOfAgent,
): AgentChoice {
  const agents = useAgentLookups();
  const preferences = usePreferences();
  const save = useSavePreference(notifySaveRefused);
  const able = agents.filter(({ agent }) => agentCan(agent, needs));
  const usable = able
    .filter(({ lookup }) => lookup.status === "found")
    .map(({ agent }) => agent);
  const asked = startsFlow ? null : (preferences.data?.agent ?? null);
  const proposed = preferences.data?.agent ?? proposedAmong(able);
  const id = startsFlow ? TASK_AGENT : proposed;
  const agent = agents.find((one) => one.agent.id === id)?.agent ?? null;
  const choosing = choosingAmong(agents, { id, asked });
  const models = useAgentModels(id);
  const refusal = useProblem({ id, agent }, needs);
  const problem = startsFlow ? null : refusal;
  const kept =
    preferences.data === undefined || choosing === null
      ? null
      : keptChoiceOf(preferences.data, choosing);
  const offersAnother = usable.some((one) => one.id !== id);
  return {
    id,
    agent,
    offered:
      offersAnother && (usable.length > 1 || problem !== null) ? usable : [],
    fixed: startsFlow,
    problem: withAnother(problem, offersAnother),
    flowNote:
      startsFlow && proposed !== id && agent !== null
        ? messageOf("AGENTS.FLOW_RUNS_WITH", { agent: agent.label }).text
        : null,
    listsSkills: agent === null || agentCan(agent, "skills"),
    kept,
    choice: startChoiceOf(withEffort(kept ?? undefined, effort), models.data),
    effort,
    preferences,
    models,
    pick: (picked) => {
      onEffort(null);
      save({ name: "agent", value: picked });
    },
    change: (change) => {
      if (preferences.data !== undefined && choosing !== null) {
        save(choiceSettingOf(preferences.data, { agent: choosing, change }));
      }
    },
    chooseEffort: onEffort,
  };
}
