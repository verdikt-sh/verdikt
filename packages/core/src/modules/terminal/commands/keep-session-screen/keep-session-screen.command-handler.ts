import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SessionService } from "@repo/core/modules/session/session.service";
import { KeepSessionScreenCommand } from "@repo/core/modules/terminal/commands/keep-session-screen/keep-session-screen.command";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";

@CommandHandler(KeepSessionScreenCommand)
@Injectable()
export class KeepSessionScreenCommandHandler implements ICommandHandler<KeepSessionScreenCommand> {
  public constructor(
    private readonly terminals: OpenTerminalsService,
    private readonly sessions: SessionService,
  ) {}

  public async execute({ props }: KeepSessionScreenCommand): Promise<boolean> {
    const pty = this.terminals.running(props.sessionId)?.pty ?? null;
    if (pty === null || !(await pty.handOverScreen())) {
      return false;
    }
    await this.sessions.screenSettled(props.sessionId);
    return true;
  }
}
