import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware } from "~/rpc/access.middleware";
import { exceptionMiddleware } from "~/rpc/exception.middleware";
import {
  toGetCommentInsightsQuery,
  toGetConversationInsightsQuery,
  toGetInsightsOverviewQuery,
  toGetLoadInsightsQuery,
  toGetSkillInsightsQuery,
  toInsightsComments,
  toInsightsConversations,
  toInsightsFilterChoices,
  toInsightsFrictions,
  toInsightsLoad,
  toInsightsOverview,
  toInsightsSkills,
  toListInsightFiltersQuery,
  toListInsightFrictionsQuery,
} from "~/rpc/mappers/insights.mapper";
import type { ServerContext } from "~/rpc/server.context";

const os = implement(serverContract.insights)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware);

export const insightsRouter = {
  filters: os.filters.handler(async ({ context }) =>
    toInsightsFilterChoices(
      await context.queryBus.execute(toListInsightFiltersQuery()),
    ),
  ),
  frictions: os.frictions.handler(async ({ context, input }) =>
    toInsightsFrictions(
      await context.queryBus.execute(toListInsightFrictionsQuery(input)),
    ),
  ),
  conversations: os.conversations.handler(async ({ context, input }) =>
    toInsightsConversations(
      await context.queryBus.execute(toGetConversationInsightsQuery(input)),
    ),
  ),
  comments: os.comments.handler(async ({ context, input }) =>
    toInsightsComments(
      await context.queryBus.execute(toGetCommentInsightsQuery(input)),
    ),
  ),
  skills: os.skills.handler(async ({ context, input }) =>
    toInsightsSkills(
      await context.queryBus.execute(toGetSkillInsightsQuery(input)),
    ),
  ),
  load: os.load.handler(async ({ context, input }) =>
    toInsightsLoad(
      await context.queryBus.execute(toGetLoadInsightsQuery(input)),
    ),
  ),
  overview: os.overview.handler(async ({ context, input }) =>
    toInsightsOverview(
      await context.queryBus.execute(toGetInsightsOverviewQuery(input)),
    ),
  ),
};
