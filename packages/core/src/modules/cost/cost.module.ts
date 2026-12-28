import { Module, type Provider } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ClaudeTokenSourceAdapter } from "@repo/core/modules/cost/adapters/token-source/claude-token-source.adapter";
import { CodexTokenSourceAdapter } from "@repo/core/modules/cost/adapters/token-source/codex-token-source.adapter";
import { InMemoryTokenSourceAdapter } from "@repo/core/modules/cost/adapters/token-source/in-memory-token-source.adapter";
import {
  TOKEN_SOURCES,
  type TokenSources,
} from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import { CostService } from "@repo/core/modules/cost/cost.service";
import { CostEntryRepository } from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository";
import { COST_ENTRY_REPOSITORY } from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import { CostExchangeRepository } from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository";
import { COST_EXCHANGE_REPOSITORY } from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository.port";
import { COST_DB } from "@repo/core/modules/cost/database/cost.tables";
import { CalendarDomainService } from "@repo/core/modules/cost/domain/services/calendar/calendar.domain-service";
import { CostAmountDomainService } from "@repo/core/modules/cost/domain/services/cost-amount/cost-amount.domain-service";
import { CostCountingDomainService } from "@repo/core/modules/cost/domain/services/cost-counting/cost-counting.domain-service";
import { CostGapDomainService } from "@repo/core/modules/cost/domain/services/cost-gap/cost-gap.domain-service";
import { CostGroupDomainService } from "@repo/core/modules/cost/domain/services/cost-group/cost-group.domain-service";
import { CostLabelDomainService } from "@repo/core/modules/cost/domain/services/cost-label/cost-label.domain-service";
import { CostTableDomainService } from "@repo/core/modules/cost/domain/services/cost-table/cost-table.domain-service";
import { CostWordingDomainService } from "@repo/core/modules/cost/domain/services/cost-wording/cost-wording.domain-service";
import { PriceDomainService } from "@repo/core/modules/cost/domain/services/price/price.domain-service";
import { GetCostReportQueryHandler } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query-handler";
import { GetTaskCostQueryHandler } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query-handler";
import { ListCostChoicesQueryHandler } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query-handler";
import { ConversationFileService } from "@repo/core/modules/cost/services/conversation-file/conversation-file.service";
import { ConversationReadingService } from "@repo/core/modules/cost/services/conversation-reading/conversation-reading.service";
import { CostCatchUpService } from "@repo/core/modules/cost/services/cost-catch-up/cost-catch-up.service";
import { CostGapService } from "@repo/core/modules/cost/services/cost-gap/cost-gap.service";
import { CostLabelsService } from "@repo/core/modules/cost/services/cost-labels/cost-labels.service";
import { CostLineService } from "@repo/core/modules/cost/services/cost-line/cost-line.service";
import { CostNamesService } from "@repo/core/modules/cost/services/cost-names/cost-names.service";
import { CostOutboxService } from "@repo/core/modules/cost/services/cost-outbox/cost-outbox.service";
import { CostOwnerService } from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostQueueService } from "@repo/core/modules/cost/services/cost-queue/cost-queue.service";
import { CostReadService } from "@repo/core/modules/cost/services/cost-read/cost-read.service";
import { CostReaderService } from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import { CostRecordService } from "@repo/core/modules/cost/services/cost-record/cost-record.service";
import { CostReportService } from "@repo/core/modules/cost/services/cost-report/cost-report.service";
import { CostSyncService } from "@repo/core/modules/cost/services/cost-sync/cost-sync.service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import { TokenReadingService } from "@repo/core/modules/cost/services/token-reading/token-reading.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

export function costRepositories(): Provider[] {
  return [
    CoreDatabaseModule.provideTables(COST_DB),
    { provide: COST_ENTRY_REPOSITORY, useClass: CostEntryRepository },
    { provide: COST_EXCHANGE_REPOSITORY, useClass: CostExchangeRepository },
  ];
}

@Module({
  imports: [
    CoreFlowModule,
    CoreLabelModule,
    CorePreferenceModule,
    CoreSessionModule,
    CoreShellEnvironmentModule,
    CoreSkillModule,
    CoreTaskModule,
    CoreTeamModule,
    CoreWorktreeModule,
  ],
  providers: [
    ...costRepositories(),
    {
      provide: TOKEN_SOURCES,
      useFactory: (
        config: CoreConfigService,
        shell: ShellEnvironmentService,
      ): TokenSources =>
        config.getAdapterMode() === "fake"
          ? {
              claude: new InMemoryTokenSourceAdapter(),
              codex: new InMemoryTokenSourceAdapter(),
            }
          : {
              claude: new ClaudeTokenSourceAdapter(shell),
              codex: new CodexTokenSourceAdapter(shell),
            },
      inject: [CoreConfigService, ShellEnvironmentService],
    },
    CalendarDomainService,
    CostAmountDomainService,
    CostCountingDomainService,
    CostGapDomainService,
    CostGroupDomainService,
    CostLabelDomainService,
    CostTableDomainService,
    CostWordingDomainService,
    PriceDomainService,
    CostWatchService,
    CostQueueService,
    CostOwnerService,
    CostRecordService,
    CostGapService,
    ConversationFileService,
    ConversationReadingService,
    TokenReadingService,
    CostCatchUpService,
    CostReaderService,
    CostLineService,
    CostReadService,
    CostNamesService,
    CostLabelsService,
    CostReportService,
    CostOutboxService,
    CostSyncService,
    CostService,
    GetTaskCostQueryHandler,
    GetCostReportQueryHandler,
    ListCostChoicesQueryHandler,
  ],
  exports: [CostService],
})
export class CoreCostModule {}
