import type { Agent } from "@repo/sdk";
import type {
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
} from "@repo/sdk/agent-account";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import { useAgentCan, useInstalledAgents } from "~/api/agent.queries";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useWindowFocus } from "~/hooks/use-window-focus";
import { accountsOfAgent, hasSeveralAccounts } from "~/lib/agent-accounts";
import {
  accountSignInsReadQuery,
  agentAccountsQuery,
} from "~/lib/agent-accounts-query";
import { agentCan } from "~/lib/agents";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";

type Opened = (overview: AgentAccountOverview) => void;

type Follow = {
  queryClient: QueryClient;
  opened: Opened;
  signal: AbortSignal;
};

async function follow({ queryClient, opened, signal }: Follow): Promise<void> {
  const { queryKey } = agentAccountsQuery();
  const shown =
    queryClient.getQueryData<AgentAccountOverviewSnapshot>(queryKey);
  let first = shown === undefined;
  if (shown !== undefined) {
    opened(shown.overview);
  }
  const changes = await orpc.agentAccount.watchOverview.call(
    { after: shown?.next ?? 0 },
    { signal },
  );
  for await (const change of changes) {
    queryClient.setQueryData(queryKey, change);
    if (first) {
      first = false;
      opened(change.overview);
    }
  }
}

export function useAgentAccountsFeed(onOpened: Opened): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const opened = useEffectEvent(onOpened);
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "agent accounts",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, opened, signal }),
      rereads: agentAccountsQuery().queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

export function useAgentAccounts(): {
  overview: AgentAccountOverview | null;
  failed: boolean;
} {
  const { data, isError } = useQuery(agentAccountsQuery());
  return {
    overview: data?.overview ?? null,
    failed: isError && data === undefined,
  };
}

export function useAccountsOfAgent(): (
  agent: string,
) => AgentAccountOverview | null {
  const { overview } = useAgentAccounts();
  const agentHas = useAgentCan();
  return (agent) =>
    overview === null || !agentHas(agent, "accounts")
      ? null
      : accountsOfAgent(overview, agent);
}

export function useAccountsSaySignIn(): (agent: Agent) => boolean {
  const { overview, failed } = useAgentAccounts();
  return (agent) => {
    if (failed || !agentCan(agent, "accounts")) {
      return false;
    }
    return (
      overview === null ||
      overview.accounts.some(
        ({ provider, own, state }) =>
          provider === agent.id && own && state !== "unknown",
      )
    );
  };
}

export function useSignedOutAccountsReadAgain(): void {
  const queryClient = useQueryClient();
  const { overview } = useAgentAccounts();
  useWindowFocus(() => {
    if (overview?.accounts.some(({ state }) => state === "signed-out")) {
      void queryClient
        .query({ ...accountSignInsReadQuery(), staleTime: 0 })
        .catch(() => null);
    }
  });
}

export function useAgentsWithAccounts(): readonly Agent[] {
  const accountsOf = useAccountsOfAgent();
  const { found, missing, unread } = useInstalledAgents();
  return [
    ...found,
    ...unread,
    ...missing.filter(({ id }) => hasSeveralAccounts(accountsOf(id))),
  ].filter((agent) => agentCan(agent, "accounts"));
}
