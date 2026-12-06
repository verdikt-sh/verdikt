import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";

@EventsHandler(SessionReplyEndedEvent)
@Injectable()
export class DocumentSessionService implements IEventHandler<SessionReplyEndedEvent> {
  public constructor(private readonly signals: TaskFolderSignalService) {}

  public handle(event: SessionReplyEndedEvent): void {
    this.signals.runBehind(() => this.signals.rescan(event.taskId));
  }
}
