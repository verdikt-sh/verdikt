import { useServer } from "~/api/server.queries";
import { PERSONAL_NAME } from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";

export type NamedSpace = { space: Space; name: string };

export function useNamedSpaces(): NamedSpace[] {
  const connections = useServer().data?.connections ?? [];
  return [
    { space: null, name: PERSONAL_NAME },
    ...connections.map(({ orgId, organisation }) => ({
      space: orgId,
      name: organisation.name,
    })),
  ];
}

export function useSpaceName(space: Space): string {
  return (
    useNamedSpaces().find((named) => named.space === space)?.name ??
    "This organization"
  );
}
