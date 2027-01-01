import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { CoreMcpServerModule } from "@repo/core/modules/mcp-server/mcp-server.module";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { InMemoryScriptDiskAdapter } from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { NodeScriptDiskAdapter } from "@repo/core/modules/script/adapters/script-disk/node-script-disk.adapter";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import { DeclineScriptCommandHandler } from "@repo/core/modules/script/commands/decline-script/decline-script.command-handler";
import { RefreshStepOutputCommandHandler } from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.command-handler";
import { RevokeTrustCommandHandler } from "@repo/core/modules/script/commands/revoke-trust/revoke-trust.command-handler";
import { RunScriptCommandHandler } from "@repo/core/modules/script/commands/run-script/run-script.command-handler";
import { StopScriptCommandHandler } from "@repo/core/modules/script/commands/stop-script/stop-script.command-handler";
import { SuggestFlowInputCommandHandler } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command-handler";
import { TestStepCommandHandler } from "@repo/core/modules/script/commands/test-step/test-step.command-handler";
import { TrustScriptCommandHandler } from "@repo/core/modules/script/commands/trust-script/trust-script.command-handler";
import { ScriptRunRepository } from "@repo/core/modules/script/database/script-run/script-run.repository";
import { SCRIPT_RUN_REPOSITORY } from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import { SCRIPT_DB } from "@repo/core/modules/script/database/script.tables";
import { StepScriptRunRepository } from "@repo/core/modules/script/database/step-script-run/step-script-run.repository";
import { STEP_SCRIPT_RUN_REPOSITORY } from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import { CommandNotFoundDomainService } from "@repo/core/modules/script/domain/services/command-not-found/command-not-found.domain-service";
import { OutputStateDomainService } from "@repo/core/modules/script/domain/services/output-state/output-state.domain-service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { ScriptLogDomainService } from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";
import { StepInputDomainService } from "@repo/core/modules/script/domain/services/step-input/step-input.domain-service";
import { SuggestionListDomainService } from "@repo/core/modules/script/domain/services/suggestion-list/suggestion-list.domain-service";
import { ToolStepEndDomainService } from "@repo/core/modules/script/domain/services/tool-step-end/tool-step-end.domain-service";
import { WorktreeEnvironmentDomainService } from "@repo/core/modules/script/domain/services/worktree-environment/worktree-environment.domain-service";
import { GetScriptRunQueryHandler } from "@repo/core/modules/script/queries/get-script-run/get-script-run.query-handler";
import { GetStepScriptRunQueryHandler } from "@repo/core/modules/script/queries/get-step-script-run/get-step-script-run.query-handler";
import { GetStepTestQueryHandler } from "@repo/core/modules/script/queries/get-step-test/get-step-test.query-handler";
import { ListStepScriptRunsQueryHandler } from "@repo/core/modules/script/queries/list-step-script-runs/list-step-script-runs.query-handler";
import { ListTrustedReposQueryHandler } from "@repo/core/modules/script/queries/list-trusted-repos/list-trusted-repos.query-handler";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { LanePlaceService } from "@repo/core/modules/script/services/lane-place/lane-place.service";
import { LaneScriptService } from "@repo/core/modules/script/services/lane-script/lane-script.service";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import { NotifyScriptService } from "@repo/core/modules/script/services/notify-script/notify-script.service";
import { OutputRefreshService } from "@repo/core/modules/script/services/output-refresh/output-refresh.service";
import { ScriptFileService } from "@repo/core/modules/script/services/script-file/script-file.service";
import { ScriptProgressService } from "@repo/core/modules/script/services/script-progress/script-progress.service";
import { ScriptRunnerService } from "@repo/core/modules/script/services/script-runner/script-runner.service";
import { ScriptRunningService } from "@repo/core/modules/script/services/script-running/script-running.service";
import { ScriptTrustService } from "@repo/core/modules/script/services/script-trust/script-trust.service";
import { ScriptTurnService } from "@repo/core/modules/script/services/script-turn/script-turn.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { ShellPlaceService } from "@repo/core/modules/script/services/shell-place/shell-place.service";
import { StartupTurnOffService } from "@repo/core/modules/script/services/startup-turn-off/startup-turn-off.service";
import { StepChannelService } from "@repo/core/modules/script/services/step-channel/step-channel.service";
import { StepContractService } from "@repo/core/modules/script/services/step-contract/step-contract.service";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { StepScriptViewService } from "@repo/core/modules/script/services/step-script/step-script-view.service";
import { StepScriptService } from "@repo/core/modules/script/services/step-script/step-script.service";
import { StepTestService } from "@repo/core/modules/script/services/step-test/step-test.service";
import { SuggestRunService } from "@repo/core/modules/script/services/suggest-run/suggest-run.service";
import {
  DEFAULT_TEARDOWN_TIMINGS,
  TEARDOWN_TIMINGS,
} from "@repo/core/modules/script/services/teardown-wait/teardown-wait.config";
import { TeardownWaitService } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.service";
import {
  DEFAULT_TOOL_CALLER_TIMINGS,
  TOOL_CALLER_TIMINGS,
} from "@repo/core/modules/script/services/tool-caller/tool-caller.config";
import { ToolCallerService } from "@repo/core/modules/script/services/tool-caller/tool-caller.service";
import { ToolStepService } from "@repo/core/modules/script/services/tool-step/tool-step.service";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreWorktreeModule,
    CoreMcpServerModule,
    CorePortModule,
    CoreTrustModule,
    CoreTaskModule,
    CoreToolModule,
    CoreFlowModule,
    CoreFlowSecretModule,
    CoreSessionModule,
    CoreGitModule,
    CoreVariantModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(SCRIPT_DB),
    CoreDeviceStorageModule.keepsTables("scripts", [
      "script_run",
      "step_script_run",
    ]),
    CoreDeviceStorageModule.registersHistory("scripts", "Scripts and commands"),
    { provide: SCRIPT_RUN_REPOSITORY, useClass: ScriptRunRepository },
    { provide: STEP_SCRIPT_RUN_REPOSITORY, useClass: StepScriptRunRepository },
    {
      provide: SCRIPT_DISK_PORT,
      useFactory: (config: CoreConfigService): ScriptDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryScriptDiskAdapter()
          : new NodeScriptDiskAdapter(),
      inject: [CoreConfigService],
    },
    CommandNotFoundDomainService,
    ScriptInterpreterDomainService,
    StepInputDomainService,
    ScriptLogDomainService,
    WorktreeEnvironmentDomainService,
    ScriptWatchService,
    ScriptProgressService,
    LiveScriptService,
    ScriptViewService,
    ScriptFileService,
    ScriptRunnerService,
    ScriptTrustService,
    ScriptService,
    ScriptTurnService,
    LaunchWaitService,
    { provide: TEARDOWN_TIMINGS, useValue: DEFAULT_TEARDOWN_TIMINGS },
    TeardownWaitService,
    StartupTurnOffService,
    ScriptRunningService,
    RunScriptCommandHandler,
    TrustScriptCommandHandler,
    DeclineScriptCommandHandler,
    StopScriptCommandHandler,
    RevokeTrustCommandHandler,
    GetScriptRunQueryHandler,
    ListTrustedReposQueryHandler,
    StepScriptViewService,
    { provide: TOOL_CALLER_TIMINGS, useValue: DEFAULT_TOOL_CALLER_TIMINGS },
    ToolCallerService,
    StepChannelService,
    StepContractService,
    StepPlaceService,
    StepScriptService,
    ToolStepEndDomainService,
    ToolStepService,
    LanePlaceService,
    LaneScriptService,
    ShellPlaceService,
    GetStepScriptRunQueryHandler,
    ListStepScriptRunsQueryHandler,
    SuggestionListDomainService,
    FrozenScriptGateService,
    SuggestRunService,
    SuggestFlowInputCommandHandler,
    OutputStateDomainService,
    OutputRefreshService,
    NotifyScriptService,
    RefreshStepOutputCommandHandler,
    StepTestService,
    TestStepCommandHandler,
    GetStepTestQueryHandler,
  ],
  exports: [ScriptService],
})
export class CoreScriptModule {}
