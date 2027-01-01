import type {
  CustomRulePreview,
  CustomRulePreviews,
  FreeUpGroups,
  MoveStatuses,
  PendingRemovals,
  PreviewCustomRulesInput,
  StoredItemsPage,
} from "@repo/sdk";
import {
  keepPreviousData,
  skipToken,
  useInfiniteQuery,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";

import {
  storageOverviewQuery,
  type StoredItemsAsked,
  storedItemsQuery,
} from "~/lib/device-storage-queries";
import { orpc } from "~/lib/host";

const NO_SIZE: StoredItemsPage["total"] = { bytes: 0, count: 0 };

type PreviewedRules = PreviewCustomRulesInput["rules"];

export function useStorageOverview() {
  return useQuery({ ...storageOverviewQuery(), refetchOnMount: "always" });
}

export function usePendingRemovals(): UseQueryResult<PendingRemovals> {
  return useQuery(orpc.deviceStorage.pendingRemovals.queryOptions());
}

export function useMoveStatuses(): UseQueryResult<MoveStatuses> {
  return useQuery(orpc.deviceStorage.moves.queryOptions());
}

export function useFreeUpGroups(): UseQueryResult<FreeUpGroups> {
  return useQuery(orpc.deviceStorage.freeUpGroups.queryOptions());
}

function customRulePreviewsQuery(rules: PreviewedRules) {
  return orpc.deviceStorage.previewCustomRules.queryOptions({
    input: rules.length === 0 ? skipToken : { rules },
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useCustomRulePreviews(
  rules: PreviewedRules,
): UseQueryResult<CustomRulePreviews> {
  return useQuery(customRulePreviewsQuery(rules));
}

export function useCustomRulePreview(
  rule: PreviewedRules[number] | null,
): UseQueryResult<CustomRulePreview | undefined> {
  return useQuery({
    ...customRulePreviewsQuery(rule === null ? [] : [rule]),
    select: ({ previews }) => previews[0],
  });
}

export function useOnlyOnServer(scope: string): {
  size: StoredItemsPage["total"];
  organisations: readonly string[];
} {
  const { data } = useQuery(
    orpc.deviceStorage.items.queryOptions({
      input: {
        kinds: ["conversations"],
        scope,
        where: "server",
        search: "",
        searchKinds: [],
        sort: "size",
        groupBy: "organisation",
        cursor: null,
        limit: 1,
      },
    }),
  );
  return {
    size: data?.total ?? NO_SIZE,
    organisations: data?.groups.map(({ key }) => key) ?? [],
  };
}

export function useStoredItems(asked: StoredItemsAsked) {
  return useInfiniteQuery(storedItemsQuery(asked));
}

export function useTeammates(): {
  teammates: readonly { id: string; name: string }[];
  isPending: boolean;
  isError: boolean;
} {
  const { data, isPending, isError } = useQuery(orpc.team.board.queryOptions());
  return {
    teammates: (data?.members ?? []).filter(({ you }) => !you),
    isPending,
    isError,
  };
}
