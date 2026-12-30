import { useQueries, type UseQueryOptions } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNamedSpaces } from "~/hooks/use-named-spaces";
import type { Space } from "~/lib/in-space";

type Holding<Data> = {
  wanted: boolean;
  query: (space: Space) => UseQueryOptions<Data>;
  holds: (data: Data) => boolean;
  personal?: boolean;
};

type Held = { isPending: boolean; space: Space | undefined };

export function useOtherSpaceHolding<Data>({
  wanted,
  query,
  holds,
  personal = true,
}: Holding<Data>): Held {
  const shown = useShownSpace();
  const others = useNamedSpaces()
    .map(({ space }) => space)
    .filter((space) => space !== shown.current && (personal || space !== null));
  const enabled = wanted && !shown.isPending;
  const reads = useQueries({
    queries: others.map((space) => ({ ...query(space), enabled })),
  });
  const index = reads.findIndex(
    ({ data }) => data !== undefined && holds(data),
  );
  return {
    isPending:
      enabled && index === -1 && reads.some(({ isPending }) => isPending),
    space: index === -1 ? undefined : others[index],
  };
}
