import type {
  InsightsStorage,
  InsightsStorageInput,
  InsightsStorageLimitPreviewInput,
  InsightsStorageLimitsInput,
  InsightsStoragePolicyInput,
  InsightsStoredKind,
  OrganisationSendRules,
  SendKind,
  SendRule,
} from "@repo/sdk";
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import { SERVER_STORAGE_WRITES } from "~/lib/device-storage-queries";
import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { readStoredAgain } from "~/lib/read-stored-again";
import type { PrunableKind } from "~/lib/stored-kinds";

type LimitChange = { maxBytes: number | null };

type KindChange = {
  kind: string;
  change: (stored: InsightsStoredKind) => InsightsStoredKind;
};

type RuleChange = { kind: SendKind; rule: SendRule };

const NOT_MEASURED_YET = { percent: null, runningOut: false } as const;

function storageKey(input: InsightsStorageInput) {
  return orpc.insights.storage.queryOptions({ input }).queryKey;
}

function withKind(
  storage: InsightsStorage,
  { kind, change }: KindChange,
): InsightsStorage {
  return {
    ...storage,
    kinds: storage.kinds.map((stored) =>
      stored.kind === kind ? change(stored) : stored,
    ),
  };
}

function withLimit(
  storage: InsightsStorage,
  change: Partial<NonNullable<InsightsStorage["limit"]>>,
): InsightsStorage {
  return storage.limit === null
    ? storage
    : { ...storage, limit: { ...storage.limit, ...change } };
}

function withRule(
  sent: OrganisationSendRules,
  { kind, rule }: RuleChange,
): OrganisationSendRules {
  return {
    ...sent,
    rules: sent.rules.map((entry) =>
      entry.kind === kind ? { ...entry, rule } : entry,
    ),
  };
}

async function readAfterTheLast(
  queryClient: QueryClient,
  orgId: string,
): Promise<void> {
  const underWay = SERVER_STORAGE_WRITES.reduce(
    (count, mutationKey) => count + queryClient.isMutating({ mutationKey }),
    0,
  );
  if (underWay === 1) {
    await readStoredAgain(queryClient, orgId);
  }
}

export function usePreviewStoragePolicy() {
  return useMutation({
    mutationKey: orpc.insights.previewStoragePolicy.mutationKey(),
    mutationFn: (input: InsightsStorageLimitsInput) =>
      orpc.insights.previewStoragePolicy.call(input),
  });
}

export function usePreviewStorageLimit() {
  return useMutation({
    mutationKey: orpc.insights.previewStorageLimit.mutationKey(),
    mutationFn: (input: InsightsStorageLimitPreviewInput) =>
      orpc.insights.previewStorageLimit.call(input),
  });
}

export function useSetStoragePolicy(input: InsightsStorageInput) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.insights.setStoragePolicy.mutationKey(),
    mutationFn: (change: InsightsStoragePolicyInput) =>
      orpc.insights.setStoragePolicy.call(change),
    onSuccess: ({ revision }, change) => {
      const { orgId: _orgId, kind, confirmed: _confirmed, ...rules } = change;
      queryClient.setQueryData<InsightsStorage>(storageKey(input), (storage) =>
        storage === undefined
          ? storage
          : withKind(storage, {
              kind,
              change: (stored) => ({
                ...stored,
                ...(rules.maxBytes === stored.policy.maxBytes
                  ? {}
                  : NOT_MEASURED_YET),
                policy: { ...rules, revision },
              }),
            }),
      );
    },
    onSettled: () => readAfterTheLast(queryClient, input.orgId),
  });
}

export function useUndoStoragePolicy(input: InsightsStorageInput) {
  const queryClient = useQueryClient();
  const { orgId } = input;
  const queryKey = storageKey(input);
  return useMutation({
    ...optimisticMutation<PrunableKind, InsightsStorage, unknown>(queryClient, {
      queryKey,
      mutationKey: orpc.insights.undoStoragePolicy.mutationKey(),
      serializedBy: (kind) => kind,
      call: async (kind, storage) => {
        const known = storage?.kinds.find((stored) => stored.kind === kind);
        const { revision } = await orpc.insights.undoStoragePolicy.call({
          orgId,
          kind,
          revision: known?.policy.revision ?? 0,
        });
        queryClient.setQueryData<InsightsStorage>(queryKey, (read) =>
          read === undefined
            ? read
            : withKind(read, {
                kind,
                change: (stored) => ({
                  ...stored,
                  policy: { ...stored.policy, revision },
                }),
              }),
        );
      },
      apply: (storage, kind) =>
        withKind(storage, {
          kind,
          change: (stored) => ({
            ...stored,
            policy: { ...stored.policy, ...stored.pending?.replaces },
            pending: null,
          }),
        }),
      revert: (storage, { input: kind, before }) =>
        withKind(storage, {
          kind,
          change: (stored) =>
            before.kinds.find((one) => one.kind === kind) ?? stored,
        }),
    }),
    onSettled: () => {
      void readAfterTheLast(queryClient, orgId);
    },
  });
}

export function useSetStorageLimit(input: InsightsStorageInput) {
  const queryClient = useQueryClient();
  const { orgId } = input;
  const queryKey = storageKey(input);
  return useMutation({
    ...optimisticMutation<LimitChange, InsightsStorage, unknown>(queryClient, {
      queryKey,
      mutationKey: orpc.insights.setStorageLimit.mutationKey(),
      serializedBy: () => orgId,
      call: async ({ maxBytes }, storage) => {
        const { revision } = await orpc.insights.setStorageLimit.call({
          orgId,
          maxBytes,
          revision: storage?.limit?.revision ?? 0,
        });
        queryClient.setQueryData<InsightsStorage>(queryKey, (read) =>
          read === undefined ? read : withLimit(read, { revision }),
        );
      },
      apply: (storage, { maxBytes }) =>
        withLimit(storage, {
          maxBytes,
          pending: null,
          ...NOT_MEASURED_YET,
        }),
      revert: (storage, { before }) => ({ ...storage, limit: before.limit }),
    }),
    onSettled: () => {
      void readAfterTheLast(queryClient, orgId);
    },
  });
}

export function useSetSendRule(orgId: string) {
  const queryClient = useQueryClient();
  const queryKey = orpc.deviceStorage.sendRules.queryOptions({
    input: { orgId },
  }).queryKey;
  return useMutation(
    optimisticMutation<RuleChange, OrganisationSendRules, unknown>(
      queryClient,
      {
        queryKey,
        mutationKey: orpc.deviceStorage.setSendRule.mutationKey(),
        serializedBy: () => orgId,
        call: async ({ kind, rule }, sent) => {
          const set = await orpc.deviceStorage.setSendRule.call({
            orgId,
            kind,
            rule,
            revision: sent?.revision ?? 0,
          });
          queryClient.setQueryData<OrganisationSendRules>(queryKey, (read) =>
            read === undefined ? read : { ...read, revision: set.revision },
          );
        },
        apply: withRule,
        revert: (sent, { input: { kind }, before }) => ({
          ...sent,
          rules: sent.rules.map((entry) =>
            entry.kind === kind
              ? (before.rules.find((one) => one.kind === kind) ?? entry)
              : entry,
          ),
        }),
      },
    ),
  );
}
