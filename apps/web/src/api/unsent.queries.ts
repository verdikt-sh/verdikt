import type {
  ServerConnection,
  SyncUnsent,
  UnsentItem,
  UnsentList,
} from "@repo/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useServer } from "~/api/server.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { syncStatusQuery } from "~/lib/host-queries";
import {
  unsentEverywhereQuery,
  unsentListOrgId,
  unsentListQuery,
} from "~/lib/unsent-list-query";

export type OrganisationUnsent = {
  connection: ServerConnection;
  items: readonly UnsentItem[];
};

type UnsentEverywhere = {
  organisations: readonly OrganisationUnsent[] | null;
  count: number;
  failed: boolean;
  readAgain: () => void;
};

const NOTHING_UNSENT: SyncUnsent = { count: 0, version: 0, trouble: false };

const NO_ITEMS: readonly UnsentItem[] = [];

export function useSyncUnsent(): SyncUnsent {
  const { data } = useQuery({
    ...syncStatusQuery(),
    enabled: false,
    select: (snapshot) => snapshot.unsent,
  });
  return data ?? NOTHING_UNSENT;
}

function useUnsentList<Selected>(
  select: (items: readonly UnsentItem[]) => Selected,
) {
  const { count, version } = useSyncUnsent();
  const { current } = useShownSpace();
  const reads = current !== null && count > 0;
  const list = useQuery({
    ...unsentListQuery({ orgId: current ?? "", version }),
    enabled: reads,
    placeholderData: (previous: UnsentList | undefined, query) =>
      query !== undefined && unsentListOrgId(query.queryKey) === current
        ? previous
        : undefined,
    select: ({ items }) => select(items),
  });
  return { list, reads };
}

export function useUnsentItems(): {
  items: readonly UnsentItem[] | null;
  failed: boolean;
  readAgain: () => void;
} {
  const { list, reads } = useUnsentList((items) => items);
  return {
    items: reads ? (list.data ?? null) : NO_ITEMS,
    failed: list.isError,
    readAgain: () => {
      void list.refetch();
    },
  };
}

export function useUnsentItem(
  kind: UnsentItem["kind"],
  rowId: string,
): UnsentItem | null {
  const { list, reads } = useUnsentList(
    (items) =>
      items.find((item) => item.kind === kind && item.rowId === rowId) ?? null,
  );
  return reads ? (list.data ?? null) : null;
}

export function useUnsentDocuments(taskId: string): readonly UnsentItem[] {
  const { list, reads } = useUnsentList((items) =>
    items.filter((item) => item.kind === "document" && item.taskId === taskId),
  );
  return reads ? (list.data ?? NO_ITEMS) : NO_ITEMS;
}

export function useTaskHasUnsent(taskId: string): boolean {
  const { list, reads } = useUnsentList((items) =>
    items.some((item) => item.taskId === taskId),
  );
  return reads && list.data === true;
}

function shownFirst(
  connections: readonly ServerConnection[],
  shown: string | null,
): ServerConnection[] {
  return connections.toSorted(
    (one, other) => Number(other.orgId === shown) - Number(one.orgId === shown),
  );
}

export function useUnsentEverywhere(): UnsentEverywhere {
  const { count, version, trouble } = useSyncUnsent();
  const server = useServer().data;
  const connections = server?.connections ?? [];
  const shown = server?.shown ?? null;
  const reads = count > 0 || connections.some(({ orgId }) => orgId !== shown);
  const lists = useQuery({
    ...unsentEverywhereQuery({
      orgIds: connections.map(({ orgId }) => orgId),
      version,
    }),
    enabled: reads,
    placeholderData: keepPreviousData,
  });
  const itemsOf = (orgId: string): readonly UnsentItem[] =>
    !reads || (trouble && orgId === shown)
      ? NO_ITEMS
      : (lists.data?.get(orgId) ?? NO_ITEMS);
  const organisations = shownFirst(connections, shown).map((connection) => ({
    connection,
    items: itemsOf(connection.orgId),
  }));
  const elsewhere = organisations.filter(
    ({ connection }) => connection.orgId !== shown,
  );
  return {
    organisations:
      server === undefined || (reads && lists.data === undefined)
        ? null
        : organisations,
    count: elsewhere.reduce((sum, { items }) => sum + items.length, count),
    failed: lists.isError,
    readAgain: () => {
      void lists.refetch();
    },
  };
}
