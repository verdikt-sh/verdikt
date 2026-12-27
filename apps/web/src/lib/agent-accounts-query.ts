import { orpc } from "~/lib/host";

export function accountSignInsReadQuery() {
  return orpc.agentAccount.overview.queryOptions({
    input: { readsSignIns: true },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function agentAccountsQuery() {
  return orpc.agentAccount.overview.queryOptions({
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
