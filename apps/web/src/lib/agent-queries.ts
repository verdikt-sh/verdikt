import { defaultAgentAmong } from "@repo/sdk/default-agent";
import { type QueryClient, queryOptions } from "@tanstack/react-query";

import { UNREAD_AGENT } from "~/lib/agents";
import { orpc } from "~/lib/host";
import { preferencesQuery } from "~/lib/host-queries";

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

export async function lookForMissingAgents(
  queryClient: QueryClient,
): Promise<void> {
  const agents = queryClient.getQueryData(agentsQuery().queryKey)?.agents ?? [];
  const notFound = agents
    .map(({ id }) => agentQuery(id).queryKey)
    .filter((queryKey) => {
      const looked = queryClient.getQueryState(queryKey);
      return looked?.status === "error" || looked?.data?.installation === null;
    });
  await Promise.all(
    notFound.map((queryKey) => queryClient.refetchQueries({ queryKey })),
  );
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
  return queryClient.refetchQueries({
    queryKey: orpc.agentProvider.find.key(),
  });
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
