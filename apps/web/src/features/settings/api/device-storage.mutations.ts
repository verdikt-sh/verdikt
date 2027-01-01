import type {
  BroughtBack,
  DeviceStorageChoices,
  FreeUpGroup,
  KeepRulePreview,
  PendingRemovals,
  PreviewKeepRuleInput,
  StorageChoicesChange,
  StoredItem,
  StoredItemRef,
  StoredItemsPage,
  StoredSize,
} from "@repo/sdk";
import { storageChoicesChangeSchema } from "@repo/sdk/preference";
import {
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { withStorageChange } from "~/features/settings/lib/storage-change";
import { changedPages, itemKey } from "~/features/settings/lib/stored-pages";
import {
  pinsOf,
  refOf,
  withoutPins,
} from "~/features/settings/lib/stored-pins";
import {
  isBeingWritten,
  STORAGE_WRITES,
  type StorageWrite,
  type StoredItemsAsked,
  storedItemsQuery,
} from "~/lib/device-storage-queries";
import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { storageChoicesQuery } from "~/lib/storage-choices-query";

type OnError = { onError: (error: unknown) => void };

type ItemPages = InfiniteData<StoredItemsPage, string | null>;

type ItemsChange = "remove" | "bring-back" | "keep" | "stop-keeping";

type ItemsToChange = { items: readonly StoredItem[]; by: ItemsChange };

const REMOVALS_KEY = ["deviceStorage", "undoRemoval"];

const ALL_BACK = { missing: [], stayed: [] };

const REFS_AT_MOST = 1000;

function changesAfter(
  queryClient: QueryClient,
  refused: StorageChoicesChange,
): StorageChoicesChange[] {
  return queryClient
    .getMutationCache()
    .findAll({ mutationKey: STORAGE_WRITES.choices, status: "pending" })
    .filter(({ state }) => state.variables !== refused)
    .flatMap(({ state }) => {
      const change = storageChoicesChangeSchema.safeParse(state.variables);
      return change.success ? [change.data] : [];
    });
}

export function useChangeStorageChoices({ onError }: OnError) {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: storageChoicesQuery().queryKey,
    mutationKey: STORAGE_WRITES.choices,
    serializedBy: () => "choices",
    call: (change: StorageChoicesChange) =>
      orpc.deviceStorage.changeChoices.call({ change }),
    apply: (choices: DeviceStorageChoices, change) =>
      withStorageChange(choices, change),
    revert: (_choices, { input, before }) =>
      changesAfter(queryClient, input).reduce(withStorageChange, before),
  });
  return useMutation({
    ...write,
    onError,
    onSettled: () => {
      write.onSettled();
      for (const read of [
        orpc.deviceStorage.freeUpGroups,
        orpc.deviceStorage.previewCustomRules,
        orpc.deviceStorage.pendingRemovals,
        orpc.deviceStorage.moves,
        orpc.deviceStorage.onlyOnServer,
      ]) {
        void queryClient.invalidateQueries({ queryKey: read.key() });
      }
    },
  });
}

export function usePreviewKeepRule({ onError }: OnError) {
  return useMutation({
    mutationFn: (input: PreviewKeepRuleInput): Promise<KeepRulePreview> =>
      orpc.deviceStorage.previewRule.call(input),
    onError,
  });
}

export function useUndoRemoval({ onError }: OnError) {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: orpc.deviceStorage.pendingRemovals.queryKey(),
    mutationKey: REMOVALS_KEY,
    call: (removalId: string) =>
      orpc.deviceStorage.undoRemoval.call({ removalId }),
    apply: ({ removals }: PendingRemovals, removalId) => ({
      removals: removals.filter(({ id }) => id !== removalId),
    }),
    revert: (_removals, { before }) => before,
  });
  return useMutation({
    ...write,
    onError,
    onSettled: () => {
      write.onSettled();
      void queryClient.invalidateQueries({
        queryKey: storageChoicesQuery().queryKey,
      });
    },
  });
}

function rereadStorage(
  queryClient: QueryClient,
  settling: StorageWrite | null = null,
): void {
  void queryClient.invalidateQueries({
    queryKey: orpc.deviceStorage.key(),
    predicate: (query) => !isBeingWritten(queryClient, { query, settling }),
  });
}

export function useFreeUp({ onError }: OnError) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (groups: FreeUpGroup[]): Promise<StoredSize> =>
      orpc.deviceStorage.freeUp.call({ groups }),
    onError,
    onSettled: () => {
      rereadStorage(queryClient);
    },
  });
}

export function useClearCaches({ onError }: OnError) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<StoredSize> =>
      orpc.deviceStorage.clearCaches.call(),
    onError,
    onSettled: () => {
      rereadStorage(queryClient);
    },
  });
}

function refsOf({ items, by }: ItemsToChange): StoredItemRef[][] {
  const refs = by === "stop-keeping" ? pinsOf(items) : items.map(refOf);
  return Array.from(
    { length: Math.ceil(refs.length / REFS_AT_MOST) },
    (_, at) => refs.slice(at * REFS_AT_MOST, (at + 1) * REFS_AT_MOST),
  );
}

async function sendItems(
  by: ItemsChange,
  items: StoredItemRef[],
): Promise<BroughtBack> {
  switch (by) {
    case "remove":
      return {
        ...(await orpc.deviceStorage.removeItems.call({ items })),
        ...ALL_BACK,
      };
    case "bring-back":
      return orpc.deviceStorage.bringBack.call({ items });
    case "keep":
    case "stop-keeping":
      await orpc.deviceStorage.changeChoices.call({
        change: { type: by === "keep" ? "pin" : "unpin", items },
      });
      return { bytes: 0, count: items.length, ...ALL_BACK };
    default:
      return by satisfies never;
  }
}

async function changeItems(asked: ItemsToChange): Promise<BroughtBack> {
  let changed: BroughtBack = { bytes: 0, count: 0, ...ALL_BACK };
  for (const refs of refsOf(asked)) {
    const { bytes, count, missing, stayed } = await sendItems(asked.by, refs);
    changed = {
      bytes: changed.bytes + bytes,
      count: changed.count + count,
      missing: [...changed.missing, ...missing],
      stayed: [...changed.stayed, ...stayed],
    };
  }
  return changed;
}

function changedItem(
  item: StoredItem,
  {
    by,
    place,
  }: {
    by: Exclude<ItemsChange, "stop-keeping">;
    place: StoredItemsAsked["where"];
  },
): StoredItem | null {
  switch (by) {
    case "remove":
      return item.where === "both" && place !== "here"
        ? { ...item, where: "server", leavesAt: null }
        : null;
    case "bring-back":
      return place === "server" ? null : { ...item, where: "both" };
    case "keep":
      return { ...item, isKept: true, pins: [...item.pins, refOf(item)] };
    default:
      return by satisfies never;
  }
}

export function useChangeItems(asked: StoredItemsAsked, { onError }: OnError) {
  const queryClient = useQueryClient();
  const write = optimisticMutation(queryClient, {
    queryKey: storedItemsQuery(asked).queryKey,
    mutationKey: STORAGE_WRITES.items,
    serializedBy: () => "items",
    call: changeItems,
    apply: (data: ItemPages, { items, by }) => {
      const changed = new Set(
        (by === "stop-keeping" ? pinsOf(items) : items).map(itemKey),
      );
      return {
        ...data,
        pages: changedPages(data.pages, (item) => {
          if (by === "stop-keeping") {
            return withoutPins(item, changed);
          }
          return changed.has(itemKey(item))
            ? changedItem(item, { by, place: asked.where })
            : item;
        }),
      };
    },
    revert: (_data, { before }) => before,
  });
  return useMutation({
    ...write,
    onError,
    onSettled: () => {
      rereadStorage(queryClient, "items");
    },
  });
}
