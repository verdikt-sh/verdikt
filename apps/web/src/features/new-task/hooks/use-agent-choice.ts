import type { Agent, AgentCapability, Effort } from "@repo/sdk";
import {
  choiceSettingOf,
  keptChoiceOf,
  type StartChoice,
} from "@repo/sdk/start-choice";

import {
  type LookedUpAgent,
  useAgentLaunchBlock,
  useAgentLookups,
  useAgentModels,
  useDefaultAgent,
} from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import type { ChosenInMenus } from "~/components/agent-menus/agent-menus";
import { agentCan, type ChoosingAgent, UNREAD_AGENT } from "~/lib/agents";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import { type FlowStart, SKILL_PREFIX } from "~/lib/skill-tokens";

export type ChosenEffort = {
  effort: Effort | null;
  onEffort: (effort: Effort | null) => void;
};

export type ChosenAgent = ChosenInMenus & {
  problem: string | null;
  flowNote: string | null;
  listsSkills: boolean;
  sign: string;
  choice: StartChoice | null;
};

type AskedOfAgent = { needs: AgentCapability; flowStart: FlowStart };

type Proposal = {
  id: string;
  proposed: string;
  byDefault: string;
  agent: Agent | null;
  choosing: ChoosingAgent | null;
  usable: readonly Agent[];
};

function proposedAmong(
  able: readonly LookedUpAgent[],
  wanted: readonly (string | null)[],
): string | null {
  const there = able.filter(({ lookup }) => lookup.status !== "missing");
  return (
    wanted.find((id) => there.some(({ agent }) => agent.id === id)) ??
    there[0]?.agent.id ??
    null
  );
}

function choosingAmong(
  agents: readonly LookedUpAgent[],
  { id, asked }: { id: string; asked: string | null },
): ChoosingAgent | null {
  const agent = agents.find((one) => one.agent.id === id)?.agent;
  return agent ?? (asked === null ? UNREAD_AGENT : null);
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
  const byDefault = useDefaultAgent();
  const proposed = proposedAmong(able, [kept, byDefault]) ?? kept ?? byDefault;
  const startsFlow = flowStart === "flow";
  const id = startsFlow ? byDefault : proposed;
  return {
    id,
    proposed,
    byDefault,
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
  { choosing, byDefault }: Pick<Proposal, "choosing" | "byDefault">,
): boolean {
  return (
    choosing?.id !== byDefault &&
    (flowStart === "looking" || flowStart === "unread")
  );
}

export function useAgentChoice(
  { effort, onEffort }: ChosenEffort,
  { needs, flowStart }: AskedOfAgent,
): ChosenAgent {
  const preferences = usePreferences();
  const save = useSavePreference(notifySaveRefused);
  const { id, proposed, byDefault, agent, choosing, usable } = useProposal(
    preferences.data?.agent ?? null,
    { needs, flowStart },
  );
  const startsFlow = flowStart === "flow";
  const models = useAgentModels(id);
  const refusal = useProblem({ id, agent }, needs);
  const unsure = isUnsure(flowStart, { choosing, byDefault });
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
    sign: agent?.skillSign ?? SKILL_PREFIX,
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
