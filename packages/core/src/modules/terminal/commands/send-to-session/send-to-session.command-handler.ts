import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SendToSessionCommand } from "@repo/core/modules/terminal/commands/send-to-session/send-to-session.command";
import { SessionTypingService } from "@repo/core/modules/terminal/services/session-typing/session-typing.service";

@CommandHandler(SendToSessionCommand)
@Injectable()
export class SendToSessionCommandHandler implements ICommandHandler<SendToSessionCommand> {
  public constructor(private readonly typing: SessionTypingService) {}

  public async execute({ props }: SendToSessionCommand): Promise<void> {
    await this.typing.send(props);
  }
}
