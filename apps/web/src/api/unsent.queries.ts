import type {
  SyncUnsent,
  UnsentElsewhere,
  UnsentItem,
  UnsentList,
} from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { syncStatusQuery } from "~/lib/host-queries";
import { unsentListOrgId, unsentListQuery } from "~/lib/unsent-list-query";

const NOTHING_UNSENT: SyncUnsent = {
  count: 0,
  waiting: 0,
  version: 0,
  trouble: false,
};

const NOWHERE: readonly UnsentElsewhere[] = [];

const NO_ITEMS: readonly UnsentItem[] = [];

export function useSyncUnsent(): SyncUnsent {
  const { data } = useQuery({
    ...syncStatusQuery(),
    enabled: false,
    select: (snapshot) => snapshot.unsent,
  });
  return data ?? NOTHING_UNSENT;
}

export function useUnsentElsewhere(): ReadonlyMap<string, number> {
  const { data = NOWHERE } = useQuery({
    ...syncStatusQuery(),
    enabled: false,
    select: (snapshot) => snapshot.unsentElsewhere,
  });
  return new Map(data.map(({ orgId, count }) => [orgId, count]));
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
