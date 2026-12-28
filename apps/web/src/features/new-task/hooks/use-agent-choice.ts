import type { Agent, AgentCapability, Effort } from "@repo/sdk";
import {
  type ChoiceChange,
  choiceSettingOf,
  keptChoiceOf,
  type StartChoice,
  type StartPreferences,
} from "@repo/sdk/start-choice";

import {
  type LookedUpAgent,
  useAgentLaunchBlock,
  useAgentLookups,
  useAgentModels,
} from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import {
  agentCan,
  type ChoosingAgent,
  TASK_AGENT,
  UNREAD_TASK_AGENT,
} from "~/lib/agents";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import {
  type FlowStart,
  SKILL_PREFIX,
  type SkillCalling,
} from "~/lib/skill-tokens";

export type ChosenEffort = {
  effort: Effort | null;
  onEffort: (effort: Effort | null) => void;
};

export type ChosenAgent = {
  id: string;
  agent: Agent | null;
  offered: readonly Agent[];
  fixed: boolean;
  problem: string | null;
  flowNote: string | null;
  listsSkills: boolean;
  calling: SkillCalling;
  kept: StartPreferences | null;
  choice: StartChoice | null;
  effort: Effort | null;
  preferences: ReturnType<typeof usePreferences>;
  models: ReturnType<typeof useAgentModels>;
  pick: (agent: string) => void;
  change: (change: ChoiceChange) => void;
  chooseEffort: (effort: Effort) => void;
};

type AskedOfAgent = { needs: AgentCapability; flowStart: FlowStart };

type Proposal = {
  id: string;
  proposed: string;
  agent: Agent | null;
  choosing: ChoosingAgent | null;
  usable: readonly Agent[];
};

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

function problemOf(
  flowStart: FlowStart,
  { refusal, unsure }: { refusal: string | null; unsure: boolean },
): string | null {
  if (flowStart === "none") {
    return refusal;
  }
  return unsure && flowStart === "unread"
    ? MESSAGES["FLOWS.NOT_LOADED"].text
    : null;
}

function withAnother(
  problem: string | null,
  offersAnother: boolean,
): string | null {
  return problem !== null && offersAnother
    ? `${problem} ${MESSAGES["AGENTS.CHOOSE_ANOTHER"].text}`
    : problem;
}

function useProposal(
  kept: string | null,
  { needs, flowStart }: AskedOfAgent,
): Proposal {
  const agents = useAgentLookups();
  const able = agents.filter(({ agent }) => agentCan(agent, needs));
  const proposed = kept ?? proposedAmong(able);
  const startsFlow = flowStart === "flow";
  const id = startsFlow ? TASK_AGENT : proposed;
  return {
    id,
    proposed,
    agent: agents.find((one) => one.agent.id === id)?.agent ?? null,
    choosing: choosingAmong(agents, { id, asked: startsFlow ? null : kept }),
    usable: able
      .filter(({ lookup }) => lookup.status === "found")
      .map(({ agent }) => agent),
  };
}

export function useProposedAgent(): string {
  const preferences = usePreferences();
  return useProposal(preferences.data?.agent ?? null, {
    needs: "sessions",
    flowStart: "none",
  }).id;
}

function isUnsure(
  flowStart: FlowStart,
  choosing: ChoosingAgent | null,
): boolean {
  return (
    choosing?.startsByDefault !== true &&
    (flowStart === "looking" || flowStart === "unread")
  );
}

export function useAgentChoice(
  { effort, onEffort }: ChosenEffort,
  { needs, flowStart }: AskedOfAgent,
): ChosenAgent {
  const preferences = usePreferences();
  const save = useSavePreference(notifySaveRefused);
  const { id, proposed, agent, choosing, usable } = useProposal(
    preferences.data?.agent ?? null,
    { needs, flowStart },
  );
  const startsFlow = flowStart === "flow";
  const models = useAgentModels(id);
  const refusal = useProblem({ id, agent }, needs);
  const unsure = isUnsure(flowStart, choosing);
  const problem = problemOf(flowStart, { refusal, unsure });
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
    problem: withAnother(problem, offersAnother && problem === refusal),
    flowNote:
      startsFlow && proposed !== id && agent !== null
        ? messageOf("AGENTS.FLOW_RUNS_WITH", { agent: agent.label }).text
        : null,
    listsSkills: agent === null || agentCan(agent, "skills"),
    calling: {
      sign: agent?.skillSign ?? SKILL_PREFIX,
      folder: agent?.skillsFolder ?? null,
    },
    kept,
    choice: unsure
      ? null
      : startChoiceOf(withEffort(kept ?? undefined, effort), models.data),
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
