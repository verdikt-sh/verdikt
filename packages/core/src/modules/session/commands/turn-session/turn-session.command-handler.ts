import { Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { TurnSessionCommand } from "@repo/core/modules/session/commands/turn-session/turn-session.command";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";

@CommandHandler(TurnSessionCommand)
@Injectable()
export class TurnSessionCommandHandler implements ICommandHandler<TurnSessionCommand> {
  public constructor(
    private readonly sessions: SessionService,
    private readonly events: EventBus,
  ) {}

  public async execute({ props }: TurnSessionCommand): Promise<void> {
    if (props.state === "on") {
      await this.sessions.bringConversationBack(props.sessionId);
    }
    const { taskId } = await this.sessions.turn(props.sessionId, props.state);
    if (props.state === "on") {
      this.events.publish(new SessionTurnedOnEvent(taskId));
    }
  }
}
