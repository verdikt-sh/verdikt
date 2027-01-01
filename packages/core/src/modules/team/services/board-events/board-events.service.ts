import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CommentThreadSavedEvent } from "@repo/core/modules/comment/domain/comment-thread/comment-thread-saved.event";
import { StorageChoicesChangedEvent } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { DocumentSavedEvent } from "@repo/core/modules/shareable-document/domain/document/document-saved.event";
import { TaskActivityChangedEvent } from "@repo/core/modules/task-activity/task-activity.service";
import { TaskSavedEvent } from "@repo/core/modules/task/domain/task/task-saved.event";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import { MemberTaskService } from "@repo/core/modules/team/services/member-task/member-task.service";

type BoardEvent =
  | TaskSavedEvent
  | DocumentSavedEvent
  | CommentThreadSavedEvent
  | MemberDirectoryChangedEvent
  | ServerStateChangedEvent
  | PreferenceChangedEvent
  | StorageChoicesChangedEvent
  | TaskActivityChangedEvent;

@EventsHandler(
  TaskSavedEvent,
  DocumentSavedEvent,
  CommentThreadSavedEvent,
  MemberDirectoryChangedEvent,
  ServerStateChangedEvent,
  PreferenceChangedEvent,
  StorageChoicesChangedEvent,
  TaskActivityChangedEvent,
)
@Injectable()
export class BoardEventsService implements IEventHandler<BoardEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly board: BoardService,
    private readonly comments: CommentService,
    private readonly memberTasks: MemberTaskService,
    private readonly copies: MemberDocumentCopyService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public handle(event: BoardEvent): void {
    if (event instanceof TaskActivityChangedEvent) {
      this.board.edited(event.taskIds);
      return;
    }
    if (event instanceof StorageChoicesChangedEvent) {
      void this.copies.choicesChanged();
      return;
    }
    if (event instanceof MemberDirectoryChangedEvent) {
      this.board.resend();
      return;
    }
    if (event instanceof PreferenceChangedEvent) {
      if (event.name === "currentOrganisation") {
        this.checkViewer();
      }
      return;
    }
    if (event instanceof ServerStateChangedEvent) {
      this.memberTasks.retryFailed();
      if (event.connected) {
        void this.copies.wake();
      }
    }
    const handled =
      event instanceof ServerStateChangedEvent
        ? this.board.checkViewer()
        : this.touch(event);
    void handled.catch((error: unknown) => {
      this.logger.warn("a change could not be shown on the board", {
        err: error,
      });
    });
  }

  private checkViewer(): void {
    void this.board.checkViewer().catch((error: unknown) => {
      this.logger.warn("the board could not follow the current organisation", {
        err: error,
      });
    });
  }

  private async touch(
    event: TaskSavedEvent | DocumentSavedEvent | CommentThreadSavedEvent,
  ): Promise<void> {
    if (event instanceof TaskSavedEvent) {
      this.board.edited(event.taskIds);
      return;
    }
    const taskId =
      event instanceof CommentThreadSavedEvent
        ? await this.comments.taskOfThread(event.threadId)
        : event.taskId;
    if (taskId !== null) {
      this.board.edited([taskId]);
    }
  }
}
