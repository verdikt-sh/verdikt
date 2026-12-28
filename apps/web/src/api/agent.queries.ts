import type {
  Agent,
  AgentCapability,
  AgentInstallation,
  FoundAgent,
} from "@repo/sdk";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  agentModelsQuery,
  agentQuery,
  agentSignInQuery,
  agentsQuery,
} from "~/lib/agent-queries";
import {
  agentCan,
  agentIn,
  agentLabelOf,
  type AgentNameOf,
  agentShortNameOf,
  TASK_AGENT,
} from "~/lib/agents";
import { MESSAGES, messageOf } from "~/lib/messages";
import { reportWriterQuery } from "~/lib/report-writer-query";

export type InstalledAgents = {
  found: readonly Agent[];
  missing: readonly Agent[];
  unread: readonly Agent[];
};

export type AgentLookup =
  | { status: "checking" }
  | { status: "failed" }
  | { status: "found"; installation: AgentInstallation }
  | { status: "missing" };

export type LookedUpAgent = {
  agent: Agent;
  lookup: AgentLookup;
  checkAgain: () => void;
};

type AgentLookupsOptions = { checkOnMount?: boolean };

type AgentAnswer = {
  data: FoundAgent | undefined;
  failed: boolean;
  looking: boolean;
};

export type AgentLaunchBlocks = {
  any: string | null;
  of: (agent: string) => string | null;
};

const NO_AGENTS: readonly Agent[] = [];

function lookupOf({ data, failed, looking }: AgentAnswer): AgentLookup {
  if (looking) {
    return { status: "checking" };
  }
  if (data !== undefined) {
    return data.installation === null
      ? { status: "missing" }
      : { status: "found", installation: data.installation };
  }
  return failed ? { status: "failed" } : { status: "checking" };
}

function useAgents(): readonly Agent[] | undefined {
  return useQuery(agentsQuery()).data?.agents;
}

export function useAgentNames(): AgentNameOf {
  const agents = useAgents();
  return (id) => agentShortNameOf(agents, id);
}

export function useAgent(id: string = TASK_AGENT): Agent | null {
  return agentIn(useAgents(), id);
}

export function useAgentOf(): (id: string) => Agent | null | undefined {
  const agents = useAgents();
  return (id) => (agents === undefined ? undefined : agentIn(agents, id));
}

export function useOtherAgent(id: string | null): Agent | null {
  const agent = agentIn(useAgents(), id ?? TASK_AGENT);
  return agent?.startsByDefault === false ? agent : null;
}

export function useAgentLabel(agent: string): string {
  return agentLabelOf(useAgents(), agent);
}

export function useAgentLookups({
  checkOnMount = false,
}: AgentLookupsOptions = {}): readonly LookedUpAgent[] {
  const queryClient = useQueryClient();
  const agents = useAgents() ?? NO_AGENTS;
  const queries = useQueries({
    queries: agents.map(({ id }) => ({
      ...agentQuery(id),
      refetchOnMount: checkOnMount ? ("always" as const) : true,
    })),
  });
  const [relaunched, setRelaunched] = useState<readonly string[]>([]);
  return agents.flatMap((agent, index) => {
    const query = queries[index];
    return query === undefined
      ? []
      : [
          {
            agent,
            lookup: lookupOf({
              data: query.data,
              failed: query.isError,
              looking:
                relaunched.includes(agent.id) ||
                (checkOnMount && !query.isFetchedAfterMount),
            }),
            checkAgain: () => {
              setRelaunched((ids) => [...ids, agent.id]);
              void query.refetch().finally(() => {
                setRelaunched((ids) => ids.filter((id) => id !== agent.id));
                void queryClient.invalidateQueries(reportWriterQuery());
              });
            },
          },
        ];
  });
}

export function useInstalledAgents(): InstalledAgents {
  const agents = useAgents() ?? NO_AGENTS;
  const installations = useQueries({
    queries: agents.map(({ id }) => agentQuery(id)),
    combine: (queries) => queries.map(({ data }) => data?.installation),
  });
  return {
    found: agents.filter((_, index) => (installations[index] ?? null) !== null),
    missing: agents.filter((_, index) => installations[index] === null),
    unread: agents.filter((_, index) => installations[index] === undefined),
  };
}

export function useAgentLaunchBlocks(): AgentLaunchBlocks {
  const agents = useAgents();
  const found = useQueries({
    queries: (agents ?? NO_AGENTS).map(({ id }) => agentQuery(id)),
    combine: (queries) => queries.map(({ data }) => data),
  });
  const isMissing = (index: number): boolean =>
    found[index]?.installation === null;
  return {
    any:
      agents !== undefined &&
      agents.length > 0 &&
      agents.every((_, index) => isMissing(index))
        ? MESSAGES["AGENTS.NONE_INSTALLED"].text
        : null,
    of: (id) => {
      const agent = agentIn(agents, id);
      if (
        agents === undefined ||
        (agent !== null && !isMissing(agents.indexOf(agent)))
      ) {
        return null;
      }
      return agent === null
        ? MESSAGES["AGENT.NOT_SET_UP"].text
        : messageOf("AGENTS.MISSING", { agent: agent.label }).text;
    },
  };
}

export function useIsUnknownAgent(agent: string): boolean {
  const agents = useAgents();
  return agents !== undefined && agentIn(agents, agent) === null;
}

export function useAgentCan(): (
  id: string,
  capability: AgentCapability,
) => boolean {
  const agents = useAgents();
  return (id, capability) =>
    agents === undefined || agentCan(agentIn(agents, id), capability);
}

export function useAgentMark(id: string): Agent | null {
  const agents = useAgents();
  const usable = useQueries({
    queries: (agents ?? NO_AGENTS).map((agent) => agentQuery(agent.id)),
    combine: (queries) =>
      queries.filter(({ data }) => (data?.installation ?? null) !== null)
        .length,
  });
  const agent = agentIn(agents, id);
  return usable > 1 || agent?.startsByDefault === false ? agent : null;
}

export function useNewLineKeys(agent: string = TASK_AGENT): string | null {
  return useAgent(agent)?.newLineKeys ?? null;
}

export function useAgentLaunchBlock(agent: string = TASK_AGENT): string | null {
  return useAgentLaunchBlocks().of(agent);
}

export function useAnyAgentLaunchBlock(): string | null {
  return useAgentLaunchBlocks().any;
}

export function useAgentSignIn({ agent, lookup }: LookedUpAgent) {
  return useQuery({
    ...agentSignInQuery(agent.id),
    enabled: lookup.status === "found" && agentCan(agent, "sign-in"),
  });
}

export function useAgentModels(agent: string = TASK_AGENT) {
  const agents = useAgents();
  return useQuery({
    ...agentModelsQuery(agent),
    enabled: agents === undefined || agentCan(agentIn(agents, agent), "models"),
  });
}
