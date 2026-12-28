import { queryOptions } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function unsentListQuery({
  orgId,
  version,
}: {
  orgId: string;
  version: number;
}) {
  return queryOptions({
    queryKey: [
      ...orpc.sync.listUnsent.key({ input: { orgId } }),
      { orgId, version },
    ],
    queryFn: ({ signal }) => orpc.sync.listUnsent.call({ orgId }, { signal }),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function unsentListOrgId(queryKey: readonly unknown[]): string | null {
  const read: unknown = queryKey.at(-1);
  const orgId: unknown =
    typeof read === "object" && read !== null
      ? Reflect.get(read, "orgId")
      : null;
  return typeof orgId === "string" ? orgId : null;
}
