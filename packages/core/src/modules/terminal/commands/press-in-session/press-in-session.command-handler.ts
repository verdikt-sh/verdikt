import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { PressInSessionCommand } from "@repo/core/modules/terminal/commands/press-in-session/press-in-session.command";
import { SessionTypingService } from "@repo/core/modules/terminal/services/session-typing/session-typing.service";

@CommandHandler(PressInSessionCommand)
@Injectable()
export class PressInSessionCommandHandler implements ICommandHandler<PressInSessionCommand> {
  public constructor(private readonly typing: SessionTypingService) {}

  public async execute({ props }: PressInSessionCommand): Promise<void> {
    await this.typing.press(props);
  }
}
