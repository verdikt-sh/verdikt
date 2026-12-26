import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { DocumentsSetAsideEvent } from "@repo/core/modules/checkpoint/domain/checkpoint/documents-set-aside.event";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@EventsHandler(DocumentsSetAsideEvent)
export class CommentFollowService implements IEventHandler<DocumentsSetAsideEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly comments: CommentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "comment" });
  }

  public async handle({ props }: DocumentsSetAsideEvent): Promise<void> {
    const { taskId, moves } = props;
    for (const move of moves) {
      try {
        await this.comments.moveDocument({ taskId, ...move });
      } catch (error) {
        this.logger.error("the comments of a document set aside stayed", {
          taskId,
          path: move.from,
          err: error,
        });
      }
    }
  }
}
