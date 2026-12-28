import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { MarkSessionReadCommand } from "@repo/core/modules/session/commands/mark-session-read/mark-session-read.command";
import { SessionService } from "@repo/core/modules/session/session.service";

@CommandHandler(MarkSessionReadCommand)
@Injectable()
export class MarkSessionReadCommandHandler implements ICommandHandler<MarkSessionReadCommand> {
  public constructor(private readonly sessions: SessionService) {}

  public async execute({ props }: MarkSessionReadCommand): Promise<void> {
    await this.sessions.markRead(props.sessionId);
  }
}
