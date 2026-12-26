import { Injectable } from "@nestjs/common";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { SyncReturnedTaskService } from "@repo/core/modules/sync/services/sync-returned-task/sync-returned-task.service";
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
    private readonly returns: SyncReturnService,
    private readonly returned: SyncReturnedTaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public move(input: TaskOrganisationMoveInput): Promise<void> {
    const { taskId } = input;
    return this.returns.afterReturn(taskId, async () => {
      await this.tasks.moveToOrganisation(input);
      const owner = await this.tasks.ownerOf(taskId);
      if (owner !== null) {
        await this.follow([{ taskId, ...owner }]);
        await this.documents.followMove(taskId);
      }
    });
  }

  public async resume(): Promise<void> {
    try {
      const owners = await this.tasks.owners();
      const returning = new Set(
        (await this.returned.underWay()).map(({ taskId }) => taskId),
      );
      await this.follow(owners.filter(({ taskId }) => !returning.has(taskId)));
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
