import type { Server, SyncStatusSnapshot } from "@repo/sdk";
import {
  type Mutation,
  type QueryClient,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import { connectionOf } from "~/hooks/use-current-connection";
import { orpc } from "~/lib/host";
import {
  invalidateServerState,
  serverQuery,
  syncStatusQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import { unsentListQuery } from "~/lib/unsent-list-query";

type RetriedIds = readonly string[] | null;

type RetryUnsent = { orgId: string; ids: RetriedIds };

type RetryMutation = Mutation<string[], Error, RetryUnsent>;

type Retry = Partial<RetryUnsent> & {
  pending: boolean;
  left: readonly string[];
};

type UnsentOfOrganisation = { orgId: string; id: string };

export type RetryOfUnsent = { retrying: boolean; triedAgain: boolean };

const SETTLES_WITHIN_MS = 10_000;

const TRIED_AGAIN_SHOWN_MS = 60_000;

function unsentOf(queryClient: QueryClient) {
  return queryClient.getQueryData<SyncStatusSnapshot>(
    syncStatusQuery().queryKey,
  )?.unsent;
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
  const before = unsentOf(queryClient)?.version;
  const reached = !isUnreachable(queryClient, orgId);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(resolve, SETTLES_WITHIN_MS, false);
  const unsubscribe = queryClient.getQueryCache().subscribe(() => {
    if (unsentOf(queryClient)?.version !== before) {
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
  { orgId, ids }: RetryUnsent,
): Promise<string[]> {
  const unsent = unsentOf(queryClient);
  if (unsent === undefined) {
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
  { orgId, ids }: RetryUnsent,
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
  return useMutation({
    mutationKey: orpc.sync.retryUnsent.mutationKey(),
    gcTime: TRIED_AGAIN_SHOWN_MS,
    mutationFn: (retry: RetryUnsent): Promise<string[]> =>
      retried(queryClient, retry),
  });
}

export function useRetriesOfUnsent(): (of: {
  orgId: string;
  id: string | null;
}) => RetryOfUnsent {
  const retries = useMutationState<Retry, RetryMutation>({
    filters: { mutationKey: orpc.sync.retryUnsent.mutationKey() },
    select: ({ state }) => ({
      ...state.variables,
      pending: state.status === "pending",
      left: state.data ?? [],
    }),
  });
  return ({ orgId, id }) => {
    const last = retries.findLast(
      ({ orgId: tried, ids = [] }) =>
        tried === orgId && (ids === null || (id !== null && ids.includes(id))),
    );
    return {
      retrying: last?.pending === true,
      triedAgain:
        last?.pending === false && id !== null && last.left.includes(id),
    };
  };
}

export function useDismissUnsent() {
  return useMutation({
    mutationKey: orpc.sync.dismissUnsent.mutationKey(),
    mutationFn: async (unsent: UnsentOfOrganisation): Promise<void> => {
      await orpc.sync.dismissUnsent.call(unsent);
    },
  });
}

export function useUnsentText() {
  return useMutation({
    mutationKey: orpc.sync.unsentText.mutationKey(),
    mutationFn: async (unsent: UnsentOfOrganisation): Promise<string | null> =>
      (await orpc.sync.unsentText.call(unsent)).text,
  });
}
