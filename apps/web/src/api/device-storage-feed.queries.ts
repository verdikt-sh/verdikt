import type { DeviceStorageChange } from "@repo/sdk";
import {
  hashKey,
  type QueryClient,
  type QueryKey,
  useQueryClient,
} from "@tanstack/react-query";

import { useHostFeed } from "~/hooks/use-host-feed";
import { isBeingWritten } from "~/lib/device-storage-queries";
import { orpc } from "~/lib/host";

type Versions = DeviceStorageChange["versions"];

const REREADS: Record<keyof Versions, () => QueryKey[]> = {
  overview: () => [orpc.deviceStorage.overview.key()],
  items: () => [
    orpc.deviceStorage.items.key(),
    orpc.deviceStorage.freeUpGroups.key(),
    orpc.deviceStorage.previewCustomRules.key(),
    orpc.deviceStorage.sendRules.key(),
  ],
  choices: () => [
    orpc.deviceStorage.choices.key(),
    orpc.deviceStorage.freeUpGroups.key(),
    orpc.deviceStorage.previewCustomRules.key(),
  ],
  rules: () => [
    orpc.deviceStorage.choices.key(),
    orpc.deviceStorage.sendRules.key(),
    orpc.deviceStorage.sendCoverage.key(),
    orpc.insights.storage.key(),
    orpc.insights.storagePolicies.key(),
  ],
  removals: () => [
    orpc.deviceStorage.pendingRemovals.key(),
    orpc.deviceStorage.items.key(),
  ],
  moves: () => [
    orpc.server.listSignedOut.key(),
    orpc.deviceStorage.moves.key(),
    orpc.deviceStorage.onlyOnServer.key(),
    orpc.deviceStorage.items.key(),
  ],
};

const CHANGES = [
  "overview",
  "items",
  "choices",
  "rules",
  "removals",
  "moves",
] as const satisfies readonly (keyof Versions)[];

interface Reread {
  queryKey: QueryKey;
  readBefore: number | null;
}

function latestOnly(
  read: (reread: Reread) => Promise<void>,
): (reread: Reread) => Promise<void> {
  const isBehind = new Map<string, boolean>();
  return async ({ queryKey, readBefore }) => {
    const name = hashKey(queryKey);
    if (isBehind.has(name)) {
      isBehind.set(name, true);
      return;
    }
    isBehind.set(name, false);
    await read({ queryKey, readBefore });
    while (isBehind.get(name) === true) {
      isBehind.set(name, false);
      await read({ queryKey, readBefore: null });
    }
    isBehind.delete(name);
  };
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const openedAt = Date.now();
  let seen: Versions | null = null;
  const readAgain = latestOnly(({ queryKey, readBefore }) =>
    queryClient.invalidateQueries({
      queryKey,
      predicate: (query) =>
        (readBefore === null || query.state.dataUpdatedAt < readBefore) &&
        !isBeingWritten(queryClient, { query, settling: null }),
    }),
  );
  const changes = await orpc.deviceStorage.watchChanges.call(
    { after: 0 },
    { signal },
  );
  for await (const { versions } of changes) {
    const known = seen;
    const arrivedAt = Date.now();
    seen = versions;
    const changed = CHANGES.filter(
      (name) => known === null || known[name] !== versions[name],
    );
    const asked = new Map(
      changed.flatMap((name) => {
        const changedBefore = versions[name] > 0 ? arrivedAt : openedAt;
        const readBefore = known === null ? changedBefore : null;
        return REREADS[name]().map(
          (queryKey) => [hashKey(queryKey), { queryKey, readBefore }] as const,
        );
      }),
    );
    for (const reread of asked.values()) {
      void readAgain(reread);
    }
  }
}

export function useDeviceStorageFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "storage changes",
    follow: (signal) => follow(queryClient, signal),
    rereads: orpc.deviceStorage.key(),
  });
}
