import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toComments,
  toConversations,
  toFilters,
  toFrictions,
  toGetCommentInsightsQuery,
  toGetConversationInsightsQuery,
  toGetInsightsOverviewQuery,
  toGetLoadInsightsQuery,
  toGetSkillInsightsQuery,
  toGetStorageInsightsQuery,
  toListInsightFiltersQuery,
  toListInsightFrictionsQuery,
  toLoad,
  toOverview,
  toPreviewStoragePolicyQuery,
  toSetStoragePolicyCommand,
  toSkills,
  toStorage,
  toStoragePolicy,
  toStoragePreview,
} from "@repo/host/rpc/mappers/insights.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const insightsRouter = {
  filters: os.insights.filters.handler(async ({ context, input }) =>
    toFilters(await context.queryBus.execute(toListInsightFiltersQuery(input))),
  ),
  frictions: os.insights.frictions.handler(async ({ context, input }) =>
    toFrictions(
      await context.queryBus.execute(toListInsightFrictionsQuery(input)),
    ),
  ),
  conversations: os.insights.conversations.handler(async ({ context, input }) =>
    toConversations(
      await context.queryBus.execute(toGetConversationInsightsQuery(input)),
    ),
  ),
  comments: os.insights.comments.handler(async ({ context, input }) =>
    toComments(
      await context.queryBus.execute(toGetCommentInsightsQuery(input)),
    ),
  ),
  skills: os.insights.skills.handler(async ({ context, input }) =>
    toSkills(await context.queryBus.execute(toGetSkillInsightsQuery(input))),
  ),
  overview: os.insights.overview.handler(async ({ context, input }) =>
    toOverview(
      await context.queryBus.execute(toGetInsightsOverviewQuery(input)),
    ),
  ),
  load: os.insights.load.handler(async ({ context, input }) =>
    toLoad(await context.queryBus.execute(toGetLoadInsightsQuery(input))),
  ),
  storage: os.insights.storage.handler(async ({ context, input }) =>
    toStorage(await context.queryBus.execute(toGetStorageInsightsQuery(input))),
  ),
  previewStoragePolicy: os.insights.previewStoragePolicy.handler(
    async ({ context, input }) =>
      toStoragePreview(
        await context.queryBus.execute(toPreviewStoragePolicyQuery(input)),
      ),
  ),
  watchStorageStatus: os.insights.watchStorageStatus.handler(
    ({ context, input, signal }) =>
      context.insights.watchStorageStatus(input, { signal }),
  ),
  setStoragePolicy: os.insights.setStoragePolicy.handler(
    async ({ context, input }) =>
      toStoragePolicy(
        await context.commandBus.execute(toSetStoragePolicyCommand(input)),
      ),
  ),
};
