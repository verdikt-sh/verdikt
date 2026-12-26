import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  FOREGROUND_COMMAND_PORT,
  type ForegroundCommandPort,
} from "@repo/core/modules/terminal/adapters/foreground-command/foreground-command.port";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";

@Injectable()
export class TaskCommandService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly terminals: OpenTerminalsService,
    @Inject(FOREGROUND_COMMAND_PORT)
    private readonly commands: ForegroundCommandPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "terminal" });
  }

  public async ofTask(taskId: string): Promise<string[]> {
    const shells = this.terminals
      .all()
      .flatMap(({ terminal, pty, programEnded, closing, ...entry }) =>
        entry.taskId === taskId &&
        terminal.program === "shell" &&
        pty !== null &&
        closing === null &&
        !programEnded
          ? [pty.pid]
          : [],
      );
    try {
      return [...new Set(await this.commands.of(shells))];
    } catch (error) {
      this.logger.warn("the commands of the terminals could not be read", {
        taskId,
        err: error,
      });
      return [];
    }
  }
}
