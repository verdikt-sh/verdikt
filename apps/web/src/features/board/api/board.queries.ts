import type { BoardMember, Card } from "@repo/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useBoardWrites } from "~/features/board/stores/board";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";

type Writes = ReturnType<typeof useBoardWrites>;

type Cursor = { orgId: string; after: number };

const WHOLE_BOARD_UNFINISHED = 0;

async function follow(
  { writes, cursor }: { writes: Writes; cursor: Cursor },
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.team.watchBoard.call(
    { after: cursor.after, space: { orgId: cursor.orgId } },
    { signal },
  );
  let members: readonly BoardMember[] | null = null;
  let cards: Card[] = [];
  for await (const change of changes) {
    if (change.members !== null) {
      members = change.members;
      cards = [];
    }
    if (members === null) {
      writes.apply(change);
      cursor.after = change.next;
      continue;
    }
    cards.push(...change.cards);
    if (change.next !== WHOLE_BOARD_UNFINISHED) {
      writes.replace({ members, cards });
      members = null;
      cards = [];
      cursor.after = change.next;
    }
  }
}

export function useFollowBoard(following: boolean): void {
  const queryClient = useQueryClient();
  const writes = useBoardWrites();
  const connection = useHostConnectionStatus();
  const orgId = useCurrentConnection().connection?.orgId ?? null;
  useEffect(() => {
    if (!following || connection !== "connected" || orgId === null) {
      return;
    }
    writes.reset(orgId);
    const stop = new AbortController();
    const cursor: Cursor = { orgId, after: 0 };
    void followAgainOnce(queryClient, {
      name: "Board",
      signal: stop.signal,
      follow: (signal) => follow({ writes, cursor }, signal),
      rereads: orpc.team.board.key(),
    });
    return () => {
      stop.abort();
    };
  }, [following, connection, orgId, queryClient, writes]);
}
