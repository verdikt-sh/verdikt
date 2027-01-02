import { Module } from "@nestjs/common";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CoreCheckpointModule } from "@repo/core/modules/checkpoint/checkpoint.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { FakeFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { AnswerStepCommandHandler } from "@repo/core/modules/flow/commands/answer-step/answer-step.command-handler";
import { ApproveStepCommandHandler } from "@repo/core/modules/flow/commands/approve-step/approve-step.command-handler";
import { ContinueStepCommandHandler } from "@repo/core/modules/flow/commands/continue-step/continue-step.command-handler";
import { CreateFlowFileCommandHandler } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command-handler";
import { DeleteFlowCommandHandler } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command-handler";
import { DiscardLocalCommandHandler } from "@repo/core/modules/flow/commands/discard-local/discard-local.command-handler";
import { EnterStepOutputCommandHandler } from "@repo/core/modules/flow/commands/enter-step-output/enter-step-output.command-handler";
import { LeaveLaneOutCommandHandler } from "@repo/core/modules/flow/commands/leave-lane-out/leave-lane-out.command-handler";
import { NextStepCommandHandler } from "@repo/core/modules/flow/commands/next-step/next-step.command-handler";
import { OneMoreRoundCommandHandler } from "@repo/core/modules/flow/commands/one-more-round/one-more-round.command-handler";
import { OpenFlowCommandHandler } from "@repo/core/modules/flow/commands/open-flow/open-flow.command-handler";
import { PauseRunCommandHandler } from "@repo/core/modules/flow/commands/pause-run/pause-run.command-handler";
import { RejectStepCommandHandler } from "@repo/core/modules/flow/commands/reject-step/reject-step.command-handler";
import { RerunStepCommandHandler } from "@repo/core/modules/flow/commands/rerun-step/rerun-step.command-handler";
import { RestartRunCommandHandler } from "@repo/core/modules/flow/commands/restart-run/restart-run.command-handler";
import { ResumeRunCommandHandler } from "@repo/core/modules/flow/commands/resume-run/resume-run.command-handler";
import { RunFlowAgainCommandHandler } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command-handler";
import { SignInFlowServerCommandHandler } from "@repo/core/modules/flow/commands/sign-in-flow-server/sign-in-flow-server.command-handler";
import { SkipStepCommandHandler } from "@repo/core/modules/flow/commands/skip-step/skip-step.command-handler";
import { StopRunCommandHandler } from "@repo/core/modules/flow/commands/stop-run/stop-run.command-handler";
import { TrustFlowScriptsCommandHandler } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command-handler";
import { TrustStepTestCommandHandler } from "@repo/core/modules/flow/commands/trust-step-test/trust-step-test.command-handler";
import { TrustStepCommandHandler } from "@repo/core/modules/flow/commands/trust-step/trust-step.command-handler";
import { WorkFromRunCommandHandler } from "@repo/core/modules/flow/commands/work-from-run/work-from-run.command-handler";
import { FlowConversationRepository } from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository";
import { FLOW_CONVERSATION_REPOSITORY } from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import { FlowRunRepository } from "@repo/core/modules/flow/database/flow-run/flow-run.repository";
import { FLOW_RUN_REPOSITORY } from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FLOW_DB } from "@repo/core/modules/flow/database/flow.tables";
import { NewFlowRepository } from "@repo/core/modules/flow/database/new-flow/new-flow.repository";
import { NEW_FLOW_REPOSITORY } from "@repo/core/modules/flow/database/new-flow/new-flow.repository.port";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { FlowSkillPickDomainService } from "@repo/core/modules/flow/domain/services/flow-skill-pick/flow-skill-pick.domain-service";
import { FlowTaskLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-task-label/flow-task-label.domain-service";
import { FlowToolTrustDomainService } from "@repo/core/modules/flow/domain/services/flow-tool-trust/flow-tool-trust.domain-service";
import { ForkNestingDomainService } from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { InputReachDomainService } from "@repo/core/modules/flow/domain/services/input-reach/input-reach.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { KeptVariantDomainService } from "@repo/core/modules/flow/domain/services/kept-variant/kept-variant.domain-service";
import { LaunchAgentDomainService } from "@repo/core/modules/flow/domain/services/launch-agent/launch-agent.domain-service";
import { LaunchAskDomainService } from "@repo/core/modules/flow/domain/services/launch-ask/launch-ask.domain-service";
import { LaunchNoteDomainService } from "@repo/core/modules/flow/domain/services/launch-note/launch-note.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { PromptDataDomainService } from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import { RunAgainDomainService } from "@repo/core/modules/flow/domain/services/run-again/run-again.domain-service";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { SnapshotStepsDomainService } from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepChangeDomainService } from "@repo/core/modules/flow/domain/services/step-change/step-change.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CountRunCodesQueryHandler } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.query-handler";
import { FindLaunchScriptQueryHandler } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.query-handler";
import { GetFlowChangesQueryHandler } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query-handler";
import { GetFlowDeletionQueryHandler } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query-handler";
import { GetFlowRunStepQueryHandler } from "@repo/core/modules/flow/queries/get-flow-run-step/get-flow-run-step.query-handler";
import { GetFlowRunQueryHandler } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query-handler";
import { GetFlowSignInQueryHandler } from "@repo/core/modules/flow/queries/get-flow-sign-in/get-flow-sign-in.query-handler";
import { GetFlowQueryHandler } from "@repo/core/modules/flow/queries/get-flow/get-flow.query-handler";
import { GetRestartCodeQueryHandler } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.query-handler";
import { GetRunAgainQueryHandler } from "@repo/core/modules/flow/queries/get-run-again/get-run-again.query-handler";
import { GetRunCodeFileQueryHandler } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query-handler";
import { GetRunCodeQueryHandler } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query-handler";
import { GetStepsOfRunQueryHandler } from "@repo/core/modules/flow/queries/get-steps-of-run/get-steps-of-run.query-handler";
import { GetWorkFromQueryHandler } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.query-handler";
import { GetWorkflowPhasesQueryHandler } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.query-handler";
import { ListFlowGroupsQueryHandler } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query-handler";
import { ListFlowsQueryHandler } from "@repo/core/modules/flow/queries/list-flows/list-flows.query-handler";
import { ListRunCodesQueryHandler } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query-handler";
import { ListSecretsQueryHandler } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.query-handler";
import { ListTaskRunsQueryHandler } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query-handler";
import { ListToolUsesQueryHandler } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.query-handler";
import { PrepareFlowQueryHandler } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query-handler";
import { PrepareStepTestQueryHandler } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.query-handler";
import { PrepareStepQueryHandler } from "@repo/core/modules/flow/queries/prepare-step/prepare-step.query-handler";
import { FlowBudgetService } from "@repo/core/modules/flow/services/flow-budget/flow-budget.service";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowChangesService } from "@repo/core/modules/flow/services/flow-changes/flow-changes.service";
import { FlowCheckService } from "@repo/core/modules/flow/services/flow-check/flow-check.service";
import { FlowCommitService } from "@repo/core/modules/flow/services/flow-commit/flow-commit.service";
import { FlowConversationsService } from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
import { FlowDeletionService } from "@repo/core/modules/flow/services/flow-deletion/flow-deletion.service";
import { FlowDetailViewService } from "@repo/core/modules/flow/services/flow-detail-view/flow-detail-view.service";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { FlowFolderReadService } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowFolderWatchService } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { FlowHeldStepViewService } from "@repo/core/modules/flow/services/flow-held-step-view/flow-held-step-view.service";
import { FlowKeptRunService } from "@repo/core/modules/flow/services/flow-kept-run/flow-kept-run.service";
import { FlowLaneRemakeService } from "@repo/core/modules/flow/services/flow-lane-remake/flow-lane-remake.service";
import { FlowLaunchService } from "@repo/core/modules/flow/services/flow-launch/flow-launch.service";
import { FlowLeftConflictService } from "@repo/core/modules/flow/services/flow-left-conflict/flow-left-conflict.service";
import { FlowLeftSkillService } from "@repo/core/modules/flow/services/flow-left-skill/flow-left-skill.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import { FlowLocalFilesService } from "@repo/core/modules/flow/services/flow-local-files/flow-local-files.service";
import { FlowMergeChoiceService } from "@repo/core/modules/flow/services/flow-merge-choice/flow-merge-choice.service";
import { FlowMergeStepService } from "@repo/core/modules/flow/services/flow-merge-step/flow-merge-step.service";
import { FlowNewPlaceService } from "@repo/core/modules/flow/services/flow-new-place/flow-new-place.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import { FlowPlaceService } from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import { FlowReadinessService } from "@repo/core/modules/flow/services/flow-readiness/flow-readiness.service";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";
import { FlowRunArchiveService } from "@repo/core/modules/flow/services/flow-run-archive/flow-run-archive.service";
import { FlowRunCodeReadService } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";
import { FlowRunCodeService } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunInterruptionService } from "@repo/core/modules/flow/services/flow-run-interruption/flow-run-interruption.service";
import { FlowRunKeyService } from "@repo/core/modules/flow/services/flow-run-key/flow-run-key.service";
import { FlowRunLaneNoticeService } from "@repo/core/modules/flow/services/flow-run-lane-notice/flow-run-lane-notice.service";
import { FlowRunLaneViewService } from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import { FlowRunMergeViewService } from "@repo/core/modules/flow/services/flow-run-merge-view/flow-run-merge-view.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowRunReturnService } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";
import { FlowRunRowService } from "@repo/core/modules/flow/services/flow-run-row/flow-run-row.service";
import {
  DEFAULT_FLOW_STOP_TIMINGS,
  FLOW_STOP_TIMINGS,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.config";
import { FlowRunStopService } from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowServerApprovalService } from "@repo/core/modules/flow/services/flow-server-approval/flow-server-approval.service";
import { FlowSessionStartService } from "@repo/core/modules/flow/services/flow-session-start/flow-session-start.service";
import { FlowStartCheckService } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowStepEnvironmentService } from "@repo/core/modules/flow/services/flow-step-environment/flow-step-environment.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowStepHandoverService } from "@repo/core/modules/flow/services/flow-step-handover/flow-step-handover.service";
import { FlowStepOutputService } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import { FlowStepSkillService } from "@repo/core/modules/flow/services/flow-step-skill/flow-step-skill.service";
import { FlowStepTestService } from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
import { FlowStepToolsService } from "@repo/core/modules/flow/services/flow-step-tools/flow-step-tools.service";
import { FlowStepTrustService } from "@repo/core/modules/flow/services/flow-step-trust/flow-step-trust.service";
import { FlowStepTurnOffService } from "@repo/core/modules/flow/services/flow-step-turn-off/flow-step-turn-off.service";
import { FlowSuggestService } from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
import { FlowSummaryWaitService } from "@repo/core/modules/flow/services/flow-summary-wait/flow-summary-wait.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { FlowToolAskViewService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask-view.service";
import { FlowToolAskService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask.service";
import { FlowToolCheckService } from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import { FlowToolStepService } from "@repo/core/modules/flow/services/flow-tool-step/flow-tool-step.service";
import { FlowToolTrustService } from "@repo/core/modules/flow/services/flow-tool-trust/flow-tool-trust.service";
import { FlowVariantStepService } from "@repo/core/modules/flow/services/flow-variant-step/flow-variant-step.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import { LaunchScriptService } from "@repo/core/modules/flow/services/launch-script/launch-script.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import { LaunchableFlowsService } from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";
import { NamedFlowService } from "@repo/core/modules/flow/services/named-flow/named-flow.service";
import { RunSkillsService } from "@repo/core/modules/flow/services/run-skills/run-skills.service";
import { SkillFreezeService } from "@repo/core/modules/flow/services/skill-freeze/skill-freeze.service";
import { StartToolsService } from "@repo/core/modules/flow/services/start-tools/start-tools.service";
import { StepAdvanceService } from "@repo/core/modules/flow/services/step-advance/step-advance.service";
import { StepWorkService } from "@repo/core/modules/flow/services/step-work/step-work.service";
import { SubFlowFreezeService } from "@repo/core/modules/flow/services/sub-flow-freeze/sub-flow-freeze.service";
import { SubFlowViewService } from "@repo/core/modules/flow/services/sub-flow-view/sub-flow-view.service";
import { SubFlowService } from "@repo/core/modules/flow/services/sub-flow/sub-flow.service";
import { TaskFlowChangesService } from "@repo/core/modules/flow/services/task-flow-changes/task-flow-changes.service";
import { TaskScriptsService } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CoreMcpServerModule } from "@repo/core/modules/mcp-server/mcp-server.module";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreCheckpointModule,
    CoreFileWatcherModule,
    CoreSkillModule,
    CoreSessionModule,
    CoreAgentProviderModule,
    CoreOpenInModule,
    CoreTrustModule,
    CoreToolModule,
    CoreFlowSecretModule,
    CoreMcpServerModule,
    CoreToolModule,
    CoreWorktreeModule,
    CorePortModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(FLOW_DB),
    { provide: FLOW_RUN_REPOSITORY, useClass: FlowRunRepository },
    { provide: NEW_FLOW_REPOSITORY, useClass: NewFlowRepository },
    {
      provide: FLOW_CONVERSATION_REPOSITORY,
      useClass: FlowConversationRepository,
    },
    {
      provide: FLOW_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): FlowDiskPort =>
        config.getAdapterMode() === "fake"
          ? new FakeFlowDiskAdapter()
          : new FsFlowDiskAdapter(logging.child({ context: "flow" })),
      inject: [CoreConfigService, LoggingService],
    },
    LaunchAskDomainService,
    LaunchNoteDomainService,
    StepIdDomainService,
    StepChangeDomainService,
    FlowReferenceDomainService,
    PromptDataDomainService,
    FlowLabelDomainService,
    FlowTaskLabelDomainService,
    FlowRouteDomainService,
    FlowInputDomainService,
    FlowResolutionDomainService,
    StepAgentDomainService,
    SkillStepDomainService,
    ToolStepDomainService,
    FlowToolTrustDomainService,
    FlowToolStepService,
    FlowToolAskService,
    FlowToolAskViewService,
    FlowJoinDomainService,
    ForkNestingDomainService,
    WorkflowStepDomainService,
    FrozenStepDomainService,
    FlowExpansionDomainService,
    FlowSkillPickDomainService,
    LaunchAgentDomainService,
    SnapshotStepsDomainService,
    ItemOverrideDomainService,
    VariantStepDomainService,
    SubFlowDomainService,
    SubFlowFreezeService,
    TaskScriptsService,
    SkillFreezeService,
    RunSkillsService,
    SubFlowService,
    SubFlowViewService,
    AskedScriptsDomainService,
    KeptVariantDomainService,
    FlowRunCodeService,
    FlowRunCodeReadService,
    FlowRunReturnService,
    LocalCopyDomainService,
    FlowEntryService,
    StepSuspensionDomainService,
    FlowService,
    FlowRunInterruptionService,
    FlowRunNoticeService,
    FlowScriptReadService,
    FlowLaunchService,
    LaunchScriptService,
    LaunchToolsService,
    StartToolsService,
    FlowToolTrustService,
    FlowToolCheckService,
    FlowServerApprovalService,
    FlowLaneRemakeService,
    FlowMergeStepService,
    FlowScriptStepService,
    FlowStartCheckService,
    FlowRunRecoveryService,
    FlowRunQueueService,
    FlowStepFailureService,
    FlowBudgetService,
    FlowRunReadService,
    FlowHeldStepViewService,
    FlowKeptRunService,
    FlowStepEnvironmentService,
    FlowLeftConflictService,
    FlowMergeChoiceService,
    FlowLeftSkillService,
    FlowRunViewService,
    FlowRunLaneViewService,
    FlowRunLaneNoticeService,
    FlowRunMergeViewService,
    FlowRunRowService,
    FlowStepOutputService,
    FlowTaskTurnService,
    FlowStepTurnOffService,
    FlowStepToolsService,
    FlowWorkflowStepService,
    FlowSummaryWaitService,
    FlowStepSkillService,
    FlowStepAnswerService,
    FlowRunControlService,
    { provide: FLOW_STOP_TIMINGS, useValue: DEFAULT_FLOW_STOP_TIMINGS },
    FlowRunStopService,
    FlowRunArchiveService,
    FlowRunAgainService,
    FlowRunKeyService,
    InputReachDomainService,
    RunAgainDomainService,
    FlowSuggestService,
    FlowFolderWatchService,
    FlowFolderReadService,
    FlowPlaceService,
    FlowReadinessService,
    LaunchableFlowsService,
    TaskFlowChangesService,
    NamedFlowService,
    FlowCatalogService,
    FlowLocalChangesService,
    FlowLocalFilesService,
    FlowNewService,
    FlowNewPlaceService,
    FlowConversationsService,
    FlowCommitService,
    FlowDeletionService,
    FlowCheckService,
    FlowChangesService,
    FlowStepTestService,
    FlowStepHandoverService,
    FlowSessionStartService,
    FlowVariantStepService,
    FlowDetailService,
    FlowDetailViewService,
    StepAdvanceService,
    StepWorkService,
    ListFlowsQueryHandler,
    GetFlowRunQueryHandler,
    ListTaskRunsQueryHandler,
    GetRunCodeFileQueryHandler,
    GetRunCodeQueryHandler,
    GetRestartCodeQueryHandler,
    GetWorkFromQueryHandler,
    CountRunCodesQueryHandler,
    ListRunCodesQueryHandler,
    GetFlowRunStepQueryHandler,
    GetWorkflowPhasesQueryHandler,
    GetStepsOfRunQueryHandler,
    NextStepCommandHandler,
    EnterStepOutputCommandHandler,
    RerunStepCommandHandler,
    AnswerStepCommandHandler,
    ApproveStepCommandHandler,
    RejectStepCommandHandler,
    OneMoreRoundCommandHandler,
    SkipStepCommandHandler,
    ContinueStepCommandHandler,
    RestartRunCommandHandler,
    WorkFromRunCommandHandler,
    RunFlowAgainCommandHandler,
    GetRunAgainQueryHandler,
    PauseRunCommandHandler,
    ResumeRunCommandHandler,
    StopRunCommandHandler,
    LeaveLaneOutCommandHandler,
    OpenFlowCommandHandler,
    DiscardLocalCommandHandler,
    CreateFlowFileCommandHandler,
    DeleteFlowCommandHandler,
    ListFlowGroupsQueryHandler,
    GetFlowQueryHandler,
    GetFlowChangesQueryHandler,
    GetFlowDeletionQueryHandler,
    PrepareFlowQueryHandler,
    FindLaunchScriptQueryHandler,
    PrepareStepTestQueryHandler,
    TrustStepTestCommandHandler,
    PrepareStepQueryHandler,
    TrustStepCommandHandler,
    FlowStepTrustService,
    GetFlowSignInQueryHandler,
    SignInFlowServerCommandHandler,
    ListSecretsQueryHandler,
    ListToolUsesQueryHandler,
    TrustFlowScriptsCommandHandler,
  ],
  exports: [FlowService],
})
export class CoreFlowModule {}
