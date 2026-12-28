import type { Server, SyncStatusSnapshot } from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { connectionOf } from "~/hooks/use-current-connection";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { orpc } from "~/lib/host";
import {
  invalidateServerState,
  serverQuery,
  syncStatusQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import { unsentListQuery } from "~/lib/unsent-list-query";

type RetriedIds = readonly string[] | null;

type Retry = { ids: RetriedIds; pending: boolean; left: readonly string[] };

export type RetryOfUnsent = { retrying: boolean; triedAgain: boolean };

const SETTLES_WITHIN_MS = 10_000;

const TRIED_AGAIN_SHOWN_MS = 60_000;

function unsentOf(queryClient: QueryClient, orgId: string) {
  const snapshot = queryClient.getQueryData<SyncStatusSnapshot>(
    syncStatusQuery().queryKey,
  );
  return snapshot?.orgId === orgId ? snapshot.unsent : undefined;
}

function isUnreachable(queryClient: QueryClient, orgId: string): boolean {
  const server = queryClient.getQueryData<Server>(serverQuery().queryKey);
  return connectionOf(server, orgId)?.link === "unreachable";
}

async function answersAgain(
  queryClient: QueryClient,
  orgId: string,
): Promise<boolean> {
  await orpc.server.check.call({ orgId });
  await invalidateServerState(queryClient);
  return !isUnreachable(queryClient, orgId);
}

function nextVersion(
  queryClient: QueryClient,
  orgId: string,
): { tried: Promise<boolean>; stop: () => void } {
  const before = unsentOf(queryClient, orgId)?.version;
  const reached = !isUnreachable(queryClient, orgId);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(resolve, SETTLES_WITHIN_MS, false);
  const unsubscribe = queryClient.getQueryCache().subscribe(() => {
    if (unsentOf(queryClient, orgId)?.version !== before) {
      resolve(true);
    } else if (reached && isUnreachable(queryClient, orgId)) {
      resolve(false);
    }
  });
  return {
    tried: promise,
    stop: () => {
      clearTimeout(timer);
      unsubscribe();
    },
  };
}

async function stillUnsent(
  queryClient: QueryClient,
  { orgId, ids }: { orgId: string; ids: RetriedIds },
): Promise<string[]> {
  const unsent = unsentOf(queryClient, orgId);
  if (unsent === undefined || unsent.count === 0) {
    return [];
  }
  const { items } = await loadQuery(
    queryClient,
    unsentListQuery({ orgId, version: unsent.version }),
  );
  return items
    .filter(({ id }) => ids === null || ids.includes(id))
    .map(({ id }) => id);
}

async function retried(
  queryClient: QueryClient,
  { orgId, ids }: { orgId: string; ids: RetriedIds },
): Promise<string[]> {
  const change = nextVersion(queryClient, orgId);
  try {
    await orpc.sync.retryUnsent.call({
      orgId,
      ids: ids === null ? null : [...ids],
    });
    const answers =
      !isUnreachable(queryClient, orgId) ||
      (await answersAgain(queryClient, orgId));
    if (!answers || !(await change.tried)) {
      return [];
    }
  } finally {
    change.stop();
  }
  return stillUnsent(queryClient, { orgId, ids });
}

export function useRetryUnsent() {
  const queryClient = useQueryClient();
  const { current: orgId } = useShownSpace();
  return useMutation({
    mutationKey: orpc.sync.retryUnsent.mutationKey(),
    gcTime: TRIED_AGAIN_SHOWN_MS,
    mutationFn: async (ids: RetriedIds): Promise<string[]> =>
      orgId === null ? [] : retried(queryClient, { orgId, ids }),
  });
}

function idsOf(value: unknown): RetriedIds {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string")
    : null;
}

export function useRetriesOfUnsent(): (id: string | null) => RetryOfUnsent {
  const retries = useMutationState<Retry>({
    filters: { mutationKey: orpc.sync.retryUnsent.mutationKey() },
    select: ({ state }) => ({
      ids: idsOf(state.variables),
      pending: state.status === "pending",
      left: idsOf(state.data) ?? [],
    }),
  });
  return (id) => {
    const last = retries.findLast(
      ({ ids }) => ids === null || (id !== null && ids.includes(id)),
    );
    return {
      retrying: last?.pending === true,
      triedAgain:
        last?.pending === false && id !== null && last.left.includes(id),
    };
  };
}

export function useDismissUnsent() {
  const { current: orgId } = useShownSpace();
  return useMutation({
    mutationKey: orpc.sync.dismissUnsent.mutationKey(),
    mutationFn: async (id: string): Promise<void> => {
      if (orgId !== null) {
        await orpc.sync.dismissUnsent.call({ orgId, id });
      }
    },
  });
}

export function useUnsentText() {
  const { current: orgId } = useShownSpace();
  return useMutation({
    mutationKey: orpc.sync.unsentText.mutationKey(),
    mutationFn: async (id: string): Promise<string | null> =>
      orgId === null
        ? null
        : (await orpc.sync.unsentText.call({ orgId, id })).text,
  });
}
