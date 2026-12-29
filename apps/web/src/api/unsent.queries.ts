import type {
  SyncUnsent,
  UnsentElsewhere,
  UnsentItem,
  UnsentList,
} from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useShownSnapshot } from "~/api/sync.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { unsentListOrgId, unsentListQuery } from "~/lib/unsent-list-query";

const NOWHERE: readonly UnsentElsewhere[] = [];

const NO_ITEMS: readonly UnsentItem[] = [];

export function useSyncUnsent(): SyncUnsent | null {
  const { data } = useShownSnapshot(({ unsent }) => unsent, {
    enabled: false,
  });
  return data ?? null;
}

export function useUnsentElsewhere(): ReadonlyMap<string, number> {
  const { data } = useShownSnapshot(({ unsentElsewhere }) => unsentElsewhere, {
    enabled: false,
  });
  return new Map((data ?? NOWHERE).map(({ orgId, count }) => [orgId, count]));
}

function useUnsentList<Selected>(
  select: (items: readonly UnsentItem[]) => Selected,
) {
  const unsent = useSyncUnsent();
  const { current } = useShownSpace();
  const reads = current !== null && unsent !== null && unsent.count > 0;
  const list = useQuery({
    ...unsentListQuery({ orgId: current ?? "", version: unsent?.version ?? 0 }),
    enabled: reads,
    placeholderData: (previous: UnsentList | undefined, query) =>
      query !== undefined && unsentListOrgId(query.queryKey) === current
        ? previous
        : undefined,
    select: ({ items }) => select(items),
  });
  return { list, reads, unknown: current !== null && unsent === null };
}

export function useUnsentItems(): {
  items: readonly UnsentItem[] | null;
  failed: boolean;
  readAgain: () => void;
} {
  const { list, reads, unknown } = useUnsentList((items) => items);
  return {
    items: reads || unknown ? (list.data ?? null) : NO_ITEMS,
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

export function useTaskIdsWithUnsent(): ReadonlySet<string> {
  const { list, reads } = useUnsentList((items) =>
    items.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
  );
  return new Set(reads ? list.data : []);
}
