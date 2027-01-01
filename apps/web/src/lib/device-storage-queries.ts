import type { StoredItemsInput } from "@repo/sdk";
import {
  keepPreviousData,
  matchQuery,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";

const FIRST_PAGE: string | null = null;

export const STORAGE_WRITES = {
  choices: ["deviceStorage", "changeChoices"],
  items: ["deviceStorage", "changeItems"],
} as const;

export const SERVER_STORAGE_WRITES = [
  orpc.insights.setStoragePolicy.mutationKey(),
  orpc.insights.undoStoragePolicy.mutationKey(),
  orpc.insights.setStorageLimit.mutationKey(),
];

const SERVER_WRITES = [
  {
    read: orpc.deviceStorage.sendRules,
    writes: [orpc.deviceStorage.setSendRule.mutationKey()],
  },
  {
    read: orpc.insights.storage,
    writes: SERVER_STORAGE_WRITES,
  },
];

export type StorageWrite = keyof typeof STORAGE_WRITES;

export type StoredItemsAsked = Omit<StoredItemsInput, "cursor">;

export function storageOverviewQuery() {
  return orpc.deviceStorage.overview.queryOptions();
}

export function storedItemsQuery(asked: StoredItemsAsked) {
  return orpc.deviceStorage.items.infiniteOptions({
    input: (cursor: string | null) => ({ ...asked, cursor }),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: ({ next }) => next,
    placeholderData: keepPreviousData,
  });
}

export function isBeingWritten(
  queryClient: QueryClient,
  { query, settling }: { query: Query; settling: StorageWrite | null },
): boolean {
  const isWriting = (write: StorageWrite): boolean =>
    queryClient.isMutating({ mutationKey: STORAGE_WRITES[write] }) >
    (settling === write ? 1 : 0);
  return (
    (matchQuery({ queryKey: orpc.deviceStorage.items.key() }, query) &&
      isWriting("items")) ||
    (matchQuery({ queryKey: orpc.deviceStorage.choices.key() }, query) &&
      isWriting("choices")) ||
    SERVER_WRITES.some(
      ({ read, writes }) =>
        matchQuery({ queryKey: read.key() }, query) &&
        writes.some(
          (mutationKey) => queryClient.isMutating({ mutationKey }) > 0,
        ),
    )
  );
}
