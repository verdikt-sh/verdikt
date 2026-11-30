import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { LockedCopiesService } from "@repo/core/modules/team/services/locked-copies/locked-copies.service";

@EventsHandler(ServerStateChangedEvent)
@Injectable()
export class LockedCopiesEventsService implements IEventHandler<ServerStateChangedEvent> {
  public constructor(private readonly copies: LockedCopiesService) {}

  public handle(event: ServerStateChangedEvent): void {
    if (event.connected) {
      void this.copies.retry();
    }
  }
}
