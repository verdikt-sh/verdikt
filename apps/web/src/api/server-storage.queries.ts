import type {
  DeviceStorageChoices,
  InsightsStorage,
  InsightsStorageInput,
  OrganisationSendRules,
} from "@repo/sdk";
import {
  keepPreviousData,
  useQueries,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { storageChoicesQuery } from "~/lib/storage-choices-query";

export function useServerStorage(
  input: InsightsStorageInput,
  enabled = true,
): UseQueryResult<InsightsStorage> {
  return useQuery(
    orpc.insights.storage.queryOptions({
      input,
      enabled,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useSendRules(
  orgId: string,
): UseQueryResult<OrganisationSendRules> {
  return useQuery(
    orpc.deviceStorage.sendRules.queryOptions({ input: { orgId } }),
  );
}

export function useSendRulesOf(
  orgIds: readonly string[],
): ReadonlyMap<string, OrganisationSendRules> {
  return useQueries({
    queries: orgIds.map((orgId) =>
      orpc.deviceStorage.sendRules.queryOptions({ input: { orgId } }),
    ),
    combine: (reads) =>
      new Map(
        reads.flatMap(({ data }, at) => {
          const orgId = orgIds[at];
          return data === undefined || orgId === undefined
            ? []
            : [[orgId, data] as const];
        }),
      ),
  });
}

export function useStorageChoices(): UseQueryResult<DeviceStorageChoices> {
  return useQuery(storageChoicesQuery());
}
