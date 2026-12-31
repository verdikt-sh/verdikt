import { Module } from "@nestjs/common";
import { CronerScheduleAdapter } from "@repo/core/modules/automation/adapters/schedule/croner-schedule.adapter";
import { SCHEDULE_PORT } from "@repo/core/modules/automation/adapters/schedule/schedule.port";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { AnswerBurstCommandHandler } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.command-handler";
import { ApproveOccurrenceCommandHandler } from "@repo/core/modules/automation/commands/approve-occurrence/approve-occurrence.command-handler";
import { CreateAutomationCommandHandler } from "@repo/core/modules/automation/commands/create-automation/create-automation.command-handler";
import { LookAtTriggerCommandHandler } from "@repo/core/modules/automation/commands/look-at-trigger/look-at-trigger.command-handler";
import { RemoveAutomationCommandHandler } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.command-handler";
import { ResumeTriggerCommandHandler } from "@repo/core/modules/automation/commands/resume-trigger/resume-trigger.command-handler";
import { RunAutomationCommandHandler } from "@repo/core/modules/automation/commands/run-automation/run-automation.command-handler";
import { SkipOccurrenceCommandHandler } from "@repo/core/modules/automation/commands/skip-occurrence/skip-occurrence.command-handler";
import { TrustTriggerToolCommandHandler } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.command-handler";
import { TurnAutomationCommandHandler } from "@repo/core/modules/automation/commands/turn-automation/turn-automation.command-handler";
import { UpdateAutomationCommandHandler } from "@repo/core/modules/automation/commands/update-automation/update-automation.command-handler";
import { AUTOMATION_DB } from "@repo/core/modules/automation/database/automation.tables";
import { AutomationRepository } from "@repo/core/modules/automation/database/automation/automation.repository";
import { AUTOMATION_REPOSITORY } from "@repo/core/modules/automation/database/automation/automation.repository.port";
import { OccurrenceRepository } from "@repo/core/modules/automation/database/occurrence/occurrence.repository";
import { OCCURRENCE_REPOSITORY } from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import { TriggerEventRepository } from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository";
import { TRIGGER_EVENT_REPOSITORY } from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import { TriggerReadingRepository } from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository";
import { TRIGGER_READING_REPOSITORY } from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import { AutomationProblemDomainService } from "@repo/core/modules/automation/domain/services/automation-problem/automation-problem.domain-service";
import { EventFillDomainService } from "@repo/core/modules/automation/domain/services/event-fill/event-fill.domain-service";
import { EventQueueDomainService } from "@repo/core/modules/automation/domain/services/event-queue/event-queue.domain-service";
import { TriggerLookDomainService } from "@repo/core/modules/automation/domain/services/trigger-look/trigger-look.domain-service";
import { GetAutomationQueryHandler } from "@repo/core/modules/automation/queries/get-automation/get-automation.query-handler";
import { GetFlowAsksQueryHandler } from "@repo/core/modules/automation/queries/get-flow-asks/get-flow-asks.query-handler";
import { GetOccurrenceQueryHandler } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.query-handler";
import { ListArchivedAutomationsQueryHandler } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.query-handler";
import { ListArchivedRunsQueryHandler } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.query-handler";
import { ListAutomationsQueryHandler } from "@repo/core/modules/automation/queries/list-automations/list-automations.query-handler";
import { ListOccurrencesQueryHandler } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.query-handler";
import { ListRunsOfTasksQueryHandler } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.query-handler";
import { PreviewScheduleQueryHandler } from "@repo/core/modules/automation/queries/preview-schedule/preview-schedule.query-handler";
import { ArchivedOccurrenceService } from "@repo/core/modules/automation/services/archived-occurrence/archived-occurrence.service";
import { AutomationChangeService } from "@repo/core/modules/automation/services/automation-change/automation-change.service";
import { AutomationCheckService } from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import { AutomationCopyService } from "@repo/core/modules/automation/services/automation-copy/automation-copy.service";
import { AutomationLookService } from "@repo/core/modules/automation/services/automation-look/automation-look.service";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationOutboxService } from "@repo/core/modules/automation/services/automation-outbox/automation-outbox.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { AutomationViewService } from "@repo/core/modules/automation/services/automation-view/automation-view.service";
import { OccurrenceArchiveService } from "@repo/core/modules/automation/services/occurrence-archive/occurrence-archive.service";
import { OccurrenceCheckService } from "@repo/core/modules/automation/services/occurrence-check/occurrence-check.service";
import { OccurrenceCountService } from "@repo/core/modules/automation/services/occurrence-count/occurrence-count.service";
import { OccurrenceLaunchService } from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
import { OccurrenceResultService } from "@repo/core/modules/automation/services/occurrence-result/occurrence-result.service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { RunPlaceService } from "@repo/core/modules/automation/services/run-place/run-place.service";
import { ScheduleDueService } from "@repo/core/modules/automation/services/schedule-due/schedule-due.service";
import { ScheduleFollowService } from "@repo/core/modules/automation/services/schedule-follow/schedule-follow.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { ShownTaskService } from "@repo/core/modules/automation/services/shown-task/shown-task.service";
import { TriggerAnswerService } from "@repo/core/modules/automation/services/trigger-answer/trigger-answer.service";
import { TriggerFollowService } from "@repo/core/modules/automation/services/trigger-follow/trigger-follow.service";
import { TriggerLookService } from "@repo/core/modules/automation/services/trigger-look/trigger-look.service";
import { TriggerQueueService } from "@repo/core/modules/automation/services/trigger-queue/trigger-queue.service";
import { TriggerViewService } from "@repo/core/modules/automation/services/trigger-view/trigger-view.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreNetworkModule } from "@repo/core/modules/network/network.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreFlowModule,
    CoreFlowSecretModule,
    CoreNetworkModule,
    CorePreferenceModule,
    CoreRepoModule,
    CoreSessionModule,
    CoreTaskModule,
    CoreTaskActivityModule,
    CoreToolModule,
    CoreWorktreeModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(AUTOMATION_DB),
    { provide: AUTOMATION_REPOSITORY, useClass: AutomationRepository },
    { provide: OCCURRENCE_REPOSITORY, useClass: OccurrenceRepository },
    { provide: TRIGGER_EVENT_REPOSITORY, useClass: TriggerEventRepository },
    { provide: TRIGGER_READING_REPOSITORY, useClass: TriggerReadingRepository },
    { provide: SCHEDULE_PORT, useClass: CronerScheduleAdapter },
    AutomationService,
    AutomationChangeService,
    AutomationCheckService,
    AutomationCopyService,
    AutomationLookService,
    AutomationNoticeService,
    AutomationOutboxService,
    AutomationProblemDomainService,
    AutomationProblemService,
    AutomationRecheckService,
    AutomationTurnService,
    AutomationViewService,
    ArchivedOccurrenceService,
    OccurrenceArchiveService,
    ShownTaskService,
    OccurrenceCheckService,
    OccurrenceLaunchService,
    OccurrenceResultService,
    OccurrenceViewService,
    OccurrenceCountService,
    ScheduleDueService,
    ScheduleFollowService,
    ScheduleService,
    TriggerAnswerService,
    TriggerFollowService,
    TriggerLookDomainService,
    TriggerLookService,
    TriggerQueueService,
    TriggerViewService,
    EventFillDomainService,
    EventQueueDomainService,
    RunPlaceService,
    CreateAutomationCommandHandler,
    UpdateAutomationCommandHandler,
    TurnAutomationCommandHandler,
    RemoveAutomationCommandHandler,
    RunAutomationCommandHandler,
    ApproveOccurrenceCommandHandler,
    SkipOccurrenceCommandHandler,
    LookAtTriggerCommandHandler,
    ResumeTriggerCommandHandler,
    AnswerBurstCommandHandler,
    TrustTriggerToolCommandHandler,
    ListArchivedAutomationsQueryHandler,
    ListArchivedRunsQueryHandler,
    ListAutomationsQueryHandler,
    GetAutomationQueryHandler,
    ListRunsOfTasksQueryHandler,
    ListOccurrencesQueryHandler,
    GetOccurrenceQueryHandler,
    PreviewScheduleQueryHandler,
    GetFlowAsksQueryHandler,
  ],
  exports: [AutomationService],
})
export class CoreAutomationModule {}
