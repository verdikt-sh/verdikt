import { Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ViewSessionCommand } from "@repo/core/modules/session/commands/view-session/view-session.command";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";

@CommandHandler(ViewSessionCommand)
@Injectable()
export class ViewSessionCommandHandler implements ICommandHandler<ViewSessionCommand> {
  public constructor(
    private readonly sessions: SessionService,
    private readonly events: EventBus,
  ) {}

  public async execute({ props }: ViewSessionCommand): Promise<void> {
    await this.sessions.view(props.sessionId, props.opened);
    if (props.sessionId !== null) {
      this.events.publish(new SessionViewedEvent(props.sessionId));
    }
  }
}
