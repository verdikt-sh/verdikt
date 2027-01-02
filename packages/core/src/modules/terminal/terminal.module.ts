import { type DynamicModule, Module } from "@nestjs/common";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { FakeForegroundCommandAdapter } from "@repo/core/modules/terminal/adapters/foreground-command/fake-foreground-command.adapter";
import {
  FOREGROUND_COMMAND_PORT,
  type ForegroundCommandPort,
} from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";
import { PsForegroundCommandAdapter } from "@repo/core/modules/terminal/adapters/foreground-command/ps-foreground-command.adapter";
import { AttachTerminalCommandHandler } from "@repo/core/modules/terminal/commands/attach-terminal/attach-terminal.command-handler";
import { CloseTerminalCommandHandler } from "@repo/core/modules/terminal/commands/close-terminal/close-terminal.command-handler";
import { KeepSessionScreenCommandHandler } from "@repo/core/modules/terminal/commands/keep-session-screen/keep-session-screen.command-handler";
import { OpenTerminalCommandHandler } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command-handler";
import { PressInSessionCommandHandler } from "@repo/core/modules/terminal/commands/press-in-session/press-in-session.command-handler";
import { ResizeTerminalCommandHandler } from "@repo/core/modules/terminal/commands/resize-terminal/resize-terminal.command-handler";
import { SendToSessionCommandHandler } from "@repo/core/modules/terminal/commands/send-to-session/send-to-session.command-handler";
import { StartSessionCommandHandler } from "@repo/core/modules/terminal/commands/start-session/start-session.command-handler";
import { AwaitSessionStartQueryHandler } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query-handler";
import { ListForegroundCommandsQueryHandler } from "@repo/core/modules/terminal/queries/list-foreground-commands/list-foreground-commands.query-handler";
import { DetachedStartService } from "@repo/core/modules/terminal/services/detached-start/detached-start.service";
import { LaunchWaitService } from "@repo/core/modules/terminal/services/launch-wait/launch-wait.service";
import { OfferedTerminalPortsService } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { SessionRestartService } from "@repo/core/modules/terminal/services/session-restart/session-restart.service";
import {
  DEFAULT_SESSION_TYPING_TIMINGS,
  SESSION_TYPING_TIMINGS,
  type SessionTypingTimings,
} from "@repo/core/modules/terminal/services/session-typing/session-typing.config";
import { SessionTypingService } from "@repo/core/modules/terminal/services/session-typing/session-typing.service";
import { StepTerminalService } from "@repo/core/modules/terminal/services/step-terminal/step-terminal.service";
import { TaskCommandService } from "@repo/core/modules/terminal/services/task-command/task-command.service";
import { TerminalPlaceService } from "@repo/core/modules/terminal/services/terminal-place/terminal-place.service";
import {
  DEFAULT_TERMINAL_TIMINGS,
  TERMINAL_TIMINGS,
  TerminalService,
  type TerminalTimings,
} from "@repo/core/modules/terminal/terminal.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

export interface TerminalModuleOptions {
  timings?: Partial<TerminalTimings>;
  typing?: Partial<SessionTypingTimings>;
}

@Module({})
export class CoreTerminalModule {
  public static forRoot({
    timings,
    typing,
  }: TerminalModuleOptions = {}): DynamicModule {
    return {
      module: CoreTerminalModule,
      imports: [
        CoreAgentAccountModule,
        CoreAgentProviderModule,
        CoreFlowModule,
        CoreScriptModule,
        CoreSessionModule,
        CoreTaskModule,
        CoreWorktreeModule,
      ],
      providers: [
        {
          provide: TERMINAL_TIMINGS,
          useValue: { ...DEFAULT_TERMINAL_TIMINGS, ...timings },
        },
        {
          provide: FOREGROUND_COMMAND_PORT,
          useFactory: (
            config: CoreConfigService,
            processes: ProcessService,
          ): ForegroundCommandPort =>
            config.getAdapterMode() === "fake"
              ? new FakeForegroundCommandAdapter()
              : new PsForegroundCommandAdapter(processes),
          inject: [CoreConfigService, ProcessService],
        },
        {
          provide: SESSION_TYPING_TIMINGS,
          useValue: { ...DEFAULT_SESSION_TYPING_TIMINGS, ...typing },
        },
        LaunchWaitService,
        OfferedTerminalPortsService,
        OpenTerminalsService,
        TerminalPlaceService,
        TerminalService,
        StepTerminalService,
        DetachedStartService,
        SessionTypingService,
        SessionRestartService,
        OpenTerminalCommandHandler,
        ResizeTerminalCommandHandler,
        AttachTerminalCommandHandler,
        CloseTerminalCommandHandler,
        TaskCommandService,
        ListForegroundCommandsQueryHandler,
        PressInSessionCommandHandler,
        KeepSessionScreenCommandHandler,
        SendToSessionCommandHandler,
        StartSessionCommandHandler,
        AwaitSessionStartQueryHandler,
      ],
      exports: [TerminalService],
    };
  }
}
