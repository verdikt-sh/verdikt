import { defaultAgentAmong } from "@repo/sdk/default-agent";
import { type QueryClient, queryOptions } from "@tanstack/react-query";

import { UNREAD_AGENT } from "~/lib/agents";
import { orpc } from "~/lib/host";
import { preferencesQuery } from "~/lib/host-queries";
import { reportWriterQuery } from "~/lib/report-writer-query";

export function agentsQuery() {
  return orpc.agentProvider.list.queryOptions({ staleTime: Infinity });
}

export function agentQuery(agent: string) {
  return orpc.agentProvider.find.queryOptions({
    input: { agent },
    staleTime: Infinity,
  });
}

export function agentSignInQuery(agent: string) {
  return orpc.agentProvider.signIn.queryOptions({ input: { agent } });
}

export function agentModelsQuery(agent: string) {
  return queryOptions({
    queryKey: orpc.agentProvider.models.queryKey({ input: { agent } }),
    queryFn: async ({ client, queryKey }) => {
      const kept = await orpc.agentProvider.models.call({
        agent,
        fresh: false,
      });
      void orpc.agentProvider.models.call({ agent, fresh: true }).then(
        (fresh) => {
          client.setQueryData(queryKey, fresh);
        },
        () => null,
      );
      return kept;
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export async function readAgentAgain(
  queryClient: QueryClient,
  agent: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: agentModelsQuery(agent).queryKey,
    }),
    queryClient.invalidateQueries(reportWriterQuery()),
  ]);
}

function isFound(queryClient: QueryClient, agent: string): boolean {
  const looked = queryClient.getQueryState(agentQuery(agent).queryKey);
  return (
    looked?.status === "success" && (looked.data?.installation ?? null) !== null
  );
}

async function lookFor(
  queryClient: QueryClient,
  { onlyMissing }: { onlyMissing: boolean },
): Promise<void> {
  const agents = queryClient.getQueryData(agentsQuery().queryKey)?.agents ?? [];
  await Promise.all(
    agents.map(async ({ id }) => {
      const { queryKey } = agentQuery(id);
      const wasFound = isFound(queryClient, id);
      const looked = queryClient.getQueryState(queryKey)?.status ?? "pending";
      if (looked === "pending" || (wasFound && onlyMissing)) {
        return;
      }
      await queryClient.refetchQueries({ queryKey });
      if (!wasFound && isFound(queryClient, id)) {
        await readAgentAgain(queryClient, id);
      }
    }),
  );
}

export function lookForMissingAgents(queryClient: QueryClient): Promise<void> {
  return lookFor(queryClient, { onlyMissing: true });
}

export async function readSignInsAgain(
  queryClient: QueryClient,
): Promise<void> {
  const agents = queryClient.getQueryData(agentsQuery().queryKey)?.agents ?? [];
  const signedOut = agents
    .map(({ id }) => agentSignInQuery(id).queryKey)
    .filter(
      (queryKey) => queryClient.getQueryData(queryKey)?.state === "signed-out",
    );
  await Promise.all(
    signedOut.map((queryKey) =>
      queryClient.refetchQueries({ queryKey, type: "active" }),
    ),
  );
}

export function lookForAgents(queryClient: QueryClient): Promise<void> {
  return lookFor(queryClient, { onlyMissing: false });
}

export async function loadDefaultAgent(
  queryClient: QueryClient,
): Promise<string> {
  const [{ agents }, { defaultAgent }] = await Promise.all([
    queryClient.query(agentsQuery()),
    queryClient.query(preferencesQuery()),
  ]);
  const looked = await Promise.all(
    agents.map(async ({ id }) => {
      const { installation } = await queryClient.query(agentQuery(id));
      return { id, isMissing: installation === null };
    }),
  );
  return (
    defaultAgentAmong(looked, defaultAgent) ?? agents[0]?.id ?? UNREAD_AGENT.id
  );
}
