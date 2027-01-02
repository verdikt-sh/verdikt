import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SessionService } from "@repo/core/modules/session/session.service";
import { StartSessionCommand } from "@repo/core/modules/terminal/commands/start-session/start-session.command";
import { DetachedStartService } from "@repo/core/modules/terminal/services/detached-start/detached-start.service";

@CommandHandler(StartSessionCommand)
@Injectable()
export class StartSessionCommandHandler implements ICommandHandler<StartSessionCommand> {
  public constructor(
    private readonly sessions: SessionService,
    private readonly starts: DetachedStartService,
  ) {}

  public async execute({ props }: StartSessionCommand): Promise<void> {
    const { sessionId, kept } = props;
    const taskId = await this.sessions.taskToStart(sessionId);
    if (taskId !== null) {
      this.starts.ask({ sessionId, taskId, kept });
    }
  }
}
