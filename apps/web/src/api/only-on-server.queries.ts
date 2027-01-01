import type { MoveStatuses } from "@repo/sdk";
import { skipToken, useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export type MovedAsked = {
  orgId: string | null;
  taskId: string | null;
  enabled: boolean;
  kinds?: readonly MoveStatuses["moves"][number]["kind"][];
};

type OutOfReach = { orgId: string; count: number };

const NONE: MoveStatuses["moves"] = [];

export function useMoved({
  orgId,
  taskId,
  enabled,
  kinds,
}: MovedAsked): MoveStatuses["moves"] {
  const { data } = useQuery(
    orpc.deviceStorage.onlyOnServer.queryOptions({
      input: enabled && orgId !== null ? { orgId, taskId } : skipToken,
    }),
  );
  const moves = data?.moves ?? NONE;
  return kinds === undefined
    ? moves
    : moves.filter(({ kind }) => kinds.includes(kind));
}

function countsOf({ moves }: MoveStatuses): OutOfReach[] {
  const byOrganisation = Map.groupBy(
    moves,
    ({ organisationId }) => organisationId,
  );
  return [...byOrganisation].flatMap(([orgId, held]) =>
    orgId === null ? [] : [{ orgId, count: held.length }],
  );
}

export function useItemsOutOfReach(): OutOfReach[] {
  const { data } = useQuery(
    orpc.deviceStorage.onlyOnServer.queryOptions({
      input: { orgId: null, taskId: null },
    }),
  );
  return data === undefined ? [] : countsOf(data);
}
