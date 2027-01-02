import { implement } from "@orpc/server";
import { serverContract } from "@repo/server-contract/index";

import { accessMiddleware, signedInMiddleware } from "~/rpc/access.middleware";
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
import { slowReadMiddleware } from "~/rpc/slow-read.middleware";

const os = implement(serverContract.insights)
  .$context<ServerContext>()
  .use(exceptionMiddleware)
  .use(accessMiddleware)
  .use(slowReadMiddleware);

export const insightsRouter = {
  filters: os.filters
    .use(signedInMiddleware)
    .handler(async ({ context }) =>
      toInsightsFilterChoices(
        await context.queryBus.execute(
          toListInsightFiltersQuery(context.viewer),
        ),
      ),
    ),
  frictions: os.frictions
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsFrictions(
        await context.queryBus.execute(
          toListInsightFrictionsQuery(input, context.viewer),
        ),
      ),
    ),
  conversations: os.conversations
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsConversations(
        await context.queryBus.execute(
          toGetConversationInsightsQuery(input, context.viewer),
        ),
      ),
    ),
  comments: os.comments
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsComments(
        await context.queryBus.execute(
          toGetCommentInsightsQuery(input, context.viewer),
        ),
      ),
    ),
  skills: os.skills
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsSkills(
        await context.queryBus.execute(
          toGetSkillInsightsQuery(input, context.viewer),
        ),
      ),
    ),
  load: os.load
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsLoad(
        await context.queryBus.execute(
          toGetLoadInsightsQuery(input, context.viewer),
        ),
      ),
    ),
  overview: os.overview
    .use(signedInMiddleware)
    .handler(async ({ context, input }) =>
      toInsightsOverview(
        await context.queryBus.execute(
          toGetInsightsOverviewQuery(input, context.viewer),
        ),
        context.viewer,
      ),
    ),
};
