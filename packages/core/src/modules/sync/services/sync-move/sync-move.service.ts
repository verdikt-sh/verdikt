import { Injectable } from "@nestjs/common";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  type TaskOrganisationMoveInput,
  TaskService,
} from "@repo/core/modules/task/task.service";

@Injectable()
export class SyncMoveService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly comments: CommentService,
    private readonly documents: ShareableDocumentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async move(input: TaskOrganisationMoveInput): Promise<void> {
    await this.tasks.moveToOrganisation(input);
    const owner = await this.tasks.ownerOf(input.taskId);
    if (owner !== null) {
      await this.follow([{ taskId: input.taskId, ...owner }]);
      await this.documents.followMove(input.taskId);
    }
  }

  public async resume(): Promise<void> {
    try {
      await this.follow(await this.tasks.owners());
    } catch (error) {
      this.logger.warn("comments and documents could not follow their task", {
        err: error,
      });
    }
  }

  private async follow(
    tasks: readonly { taskId: string; orgId: string; owner: string }[],
  ): Promise<void> {
    await this.comments.followTasks(tasks);
    await this.documents.followTasks(tasks);
  }
}
