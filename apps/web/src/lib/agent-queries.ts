import { queryOptions } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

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
