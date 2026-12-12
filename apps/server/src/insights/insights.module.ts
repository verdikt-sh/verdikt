import { Module } from "@nestjs/common";

import { AccountsModule } from "~/accounts/accounts.module";
import { ConversationsModule } from "~/conversations/conversations.module";
import { FrictionsModule } from "~/frictions/frictions.module";
import { GetCommentInsightsQueryHandler } from "~/insights/queries/get-comment-insights/get-comment-insights.query-handler";
import { GetConversationInsightsQueryHandler } from "~/insights/queries/get-conversation-insights/get-conversation-insights.query-handler";
import { GetInsightsOverviewQueryHandler } from "~/insights/queries/get-insights-overview/get-insights-overview.query-handler";
import { GetLoadInsightsQueryHandler } from "~/insights/queries/get-load-insights/get-load-insights.query-handler";
import { GetSkillInsightsQueryHandler } from "~/insights/queries/get-skill-insights/get-skill-insights.query-handler";
import { ListInsightFiltersQueryHandler } from "~/insights/queries/list-insight-filters/list-insight-filters.query-handler";
import { ListInsightFrictionsQueryHandler } from "~/insights/queries/list-insight-frictions/list-insight-frictions.query-handler";
import { LoadModule } from "~/load/load.module";
import { SkillUsesModule } from "~/skill-uses/skill-uses.module";
import { StorageModule } from "~/storage/storage.module";
import { SyncModule } from "~/sync/sync.module";

@Module({
  imports: [
    AccountsModule,
    ConversationsModule,
    FrictionsModule,
    LoadModule,
    SkillUsesModule,
    StorageModule,
    SyncModule,
  ],
  providers: [
    GetCommentInsightsQueryHandler,
    GetConversationInsightsQueryHandler,
    GetInsightsOverviewQueryHandler,
    GetLoadInsightsQueryHandler,
    GetSkillInsightsQueryHandler,
    ListInsightFiltersQueryHandler,
    ListInsightFrictionsQueryHandler,
  ],
})
export class InsightsModule {}
