import type {
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFiltersInput,
  InsightsFrictions,
  InsightsFrictionsInput,
  InsightsLoad,
  InsightsOverview,
  InsightsSkills,
  InsightsSkillsInput,
  InsightsStorageBreakdown,
  SendCoverage,
} from "@repo/sdk";
import {
  keepPreviousData,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function useInsightsChoices(
  orgId: string,
): UseQueryResult<InsightsFilterChoices> {
  return useQuery(orpc.insights.filters.queryOptions({ input: { orgId } }));
}

export function useInsightsFrictions(
  input: InsightsFrictionsInput,
): UseQueryResult<InsightsFrictions> {
  return useQuery(
    orpc.insights.frictions.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInsightsConversations(
  input: InsightsFiltersInput,
): UseQueryResult<InsightsConversations> {
  return useQuery(
    orpc.insights.conversations.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInsightsComments(
  input: InsightsFiltersInput,
): UseQueryResult<InsightsComments> {
  return useQuery(
    orpc.insights.comments.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInsightsSkills(
  input: InsightsSkillsInput,
): UseQueryResult<InsightsSkills> {
  return useQuery(
    orpc.insights.skills.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInsightsOverview(
  input: InsightsFiltersInput,
): UseQueryResult<InsightsOverview> {
  return useQuery(
    orpc.insights.overview.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInsightsLoad(
  input: InsightsFiltersInput,
): UseQueryResult<InsightsLoad> {
  return useQuery(
    orpc.insights.load.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useStorageBreakdown(
  orgId: string,
): UseQueryResult<InsightsStorageBreakdown> {
  return useQuery(
    orpc.insights.storageBreakdown.queryOptions({ input: { orgId } }),
  );
}

export function useSendCoverage(orgId: string): UseQueryResult<SendCoverage> {
  return useQuery(
    orpc.deviceStorage.sendCoverage.queryOptions({ input: { orgId } }),
  );
}
