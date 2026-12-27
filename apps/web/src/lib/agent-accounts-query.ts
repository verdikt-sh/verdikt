import { orpc } from "~/lib/host";

export function agentAccountsQuery() {
  return orpc.agentAccount.overview.queryOptions({
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
