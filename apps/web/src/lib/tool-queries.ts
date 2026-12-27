import { orpc } from "~/lib/host";
import type { ToolRef } from "~/lib/tool-ref";

export function toolGroupsQuery() {
  return orpc.tool.groups.queryOptions({ staleTime: Infinity });
}

export function toolQuery({ repoId, name }: ToolRef) {
  return orpc.tool.get.queryOptions({
    input: { repoId, name },
    staleTime: Infinity,
  });
}
