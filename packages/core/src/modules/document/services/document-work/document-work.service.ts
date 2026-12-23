import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { TaskRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/task-run-changed.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";

type WorkEvent = SessionReplyEndedEvent | TaskRunChangedEvent;

@EventsHandler(SessionReplyEndedEvent, TaskRunChangedEvent)
@Injectable()
export class DocumentWorkService implements IEventHandler<WorkEvent> {
  public constructor(private readonly signals: TaskFolderSignalService) {}

  public handle(event: WorkEvent): void {
    this.signals.runBehind(() => this.signals.rescan(event.taskId));
  }
}
