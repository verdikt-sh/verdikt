import { type DynamicModule, Module } from "@nestjs/common";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { AttachTerminalCommandHandler } from "@repo/core/modules/terminal/commands/attach-terminal/attach-terminal.command-handler";
import { CloseTerminalCommandHandler } from "@repo/core/modules/terminal/commands/close-terminal/close-terminal.command-handler";
import { OpenTerminalCommandHandler } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command-handler";
import { ResizeTerminalCommandHandler } from "@repo/core/modules/terminal/commands/resize-terminal/resize-terminal.command-handler";
import { OfferedTerminalPortsService } from "@repo/core/modules/terminal/services/offered-terminal-ports/offered-terminal-ports.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { StepTerminalService } from "@repo/core/modules/terminal/services/step-terminal/step-terminal.service";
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
}

@Module({})
export class CoreTerminalModule {
  public static forRoot({
    timings,
  }: TerminalModuleOptions = {}): DynamicModule {
    return {
      module: CoreTerminalModule,
      imports: [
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
        OfferedTerminalPortsService,
        OpenTerminalsService,
        TerminalPlaceService,
        TerminalService,
        StepTerminalService,
        OpenTerminalCommandHandler,
        ResizeTerminalCommandHandler,
        AttachTerminalCommandHandler,
        CloseTerminalCommandHandler,
      ],
      exports: [TerminalService],
    };
  }
}
