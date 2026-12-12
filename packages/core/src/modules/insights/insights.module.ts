import { Module } from "@nestjs/common";
import { SetStoragePolicyCommandHandler } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.command-handler";
import { InsightsService } from "@repo/core/modules/insights/insights.service";
import { GetCommentInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-comment-insights/get-comment-insights.query-handler";
import { GetConversationInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-conversation-insights/get-conversation-insights.query-handler";
import { GetInsightsOverviewQueryHandler } from "@repo/core/modules/insights/queries/get-insights-overview/get-insights-overview.query-handler";
import { GetLoadInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-load-insights/get-load-insights.query-handler";
import { GetSkillInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-skill-insights/get-skill-insights.query-handler";
import { GetStorageInsightsQueryHandler } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query-handler";
import { ListInsightFiltersQueryHandler } from "@repo/core/modules/insights/queries/list-insight-filters/list-insight-filters.query-handler";
import { ListInsightFrictionsQueryHandler } from "@repo/core/modules/insights/queries/list-insight-frictions/list-insight-frictions.query-handler";
import { PreviewStoragePolicyQueryHandler } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query-handler";
import { StorageStatusService } from "@repo/core/modules/insights/services/storage-status/storage-status.service";

@Module({
  providers: [
    GetCommentInsightsQueryHandler,
    GetConversationInsightsQueryHandler,
    GetLoadInsightsQueryHandler,
    GetSkillInsightsQueryHandler,
    GetInsightsOverviewQueryHandler,
    GetStorageInsightsQueryHandler,
    ListInsightFiltersQueryHandler,
    ListInsightFrictionsQueryHandler,
    PreviewStoragePolicyQueryHandler,
    SetStoragePolicyCommandHandler,
    StorageStatusService,
    InsightsService,
  ],
  exports: [InsightsService],
})
export class CoreInsightsModule {}
