import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  COMMAND_MAILBOX_PORT,
  type CommandMailboxPort,
} from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import {
  COMMAND_ANSWERS_VARIABLE,
  COMMAND_REQUESTS_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionFrictionService } from "@repo/core/modules/session/services/session-friction/session-friction.service";
import { SessionHookAnswersService } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";

export interface MailboxOwner {
  taskId: string;
  sessionId: string;
}

export interface SessionMailbox {
  requestsFolder: string;
  commandFolder: string;
  env: Record<string, string>;
}

@Injectable()
export class SessionMailboxService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(COMMAND_MAILBOX_PORT) private readonly port: CommandMailboxPort,
    private readonly answers: SessionHookAnswersService,
    private readonly plugins: SessionPluginsService,
    private readonly frictions: SessionFrictionService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-mailbox" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.port.discardLeftovers();
    } catch (error) {
      this.logger.warn("the command mailboxes left could not be removed", {
        err: error,
      });
    }
  }

  public async open({
    taskId,
    sessionId,
  }: MailboxOwner): Promise<SessionMailbox | null> {
    const path = await this.plugins.commandPath();
    const run = this.answers.commandOf({ kind: "session", taskId, sessionId });
    if (path === null || run === null) {
      return null;
    }
    try {
      const { requestsFolder, answersFolder } = await this.port.open(
        sessionId,
        run,
      );
      return {
        requestsFolder,
        commandFolder: path.folder,
        env: {
          ...path.env,
          [COMMAND_REQUESTS_VARIABLE]: requestsFolder,
          [COMMAND_ANSWERS_VARIABLE]: answersFolder,
        },
      };
    } catch (error) {
      this.logger.warn("the command mailbox of a session could not open", {
        sessionId,
        err: error,
      });
      return null;
    }
  }

  public async close({ taskId, sessionId }: MailboxOwner): Promise<void> {
    this.frictions.forget(sessionId);
    this.answers.commandsEnded({ kind: "session", taskId, sessionId });
    try {
      await this.port.close(sessionId);
    } catch (error) {
      this.logger.warn("the command mailbox of a session could not close", {
        sessionId,
        err: error,
      });
    }
  }
}
