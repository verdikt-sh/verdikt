import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { DELETION_REFUSALS } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.catalog";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { isServerWide } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CONVERSATION_DELETION_FEATURE } from "@repo/server-contract/protocol";

interface ReturnedFrom {
  taskId: string;
  orgId: string;
}

@Injectable()
export class CopyDeletionService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly sync: SyncService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async deleteReturned(
    member: ConversationUploadOwner,
    isClosed: () => boolean,
  ): Promise<void> {
    const { orgId } = member;
    if (!(await this.mayAsk(orgId))) {
      return;
    }
    for (const taskId of await this.sync.tasksWithCopiesToDelete(member)) {
      if (isClosed() || (await this.attempt({ taskId, orgId })) === "stop") {
        return;
      }
    }
  }

  private async attempt(task: ReturnedFrom): Promise<"go-on" | "stop"> {
    try {
      if (!(await this.isBack(task))) {
        await this.deleteCopies(task);
      }
      return "go-on";
    } catch (error) {
      if (isServerWide(error)) {
        this.logger.info(
          "a deletion of conversation copies waits for the server",
          {
            ...task,
            err: error,
          },
        );
        return "stop";
      }
      this.logger.warn(
        "the conversation copies of a returned task could not be deleted",
        { ...task, err: error },
      );
      return "go-on";
    }
  }

  private async deleteCopies(task: ReturnedFrom): Promise<void> {
    const answer = await this.server.callConversationUploads({
      orgId: task.orgId,
      send: async (uploads, session) => {
        if (!(await this.forgetUploadsUnlessBack(task))) {
          return { ok: true, value: "not-asked" };
        }
        const asked = await uploads.deleteCopies(session, task.taskId);
        return asked.ok ? { ok: true, value: "deleted" } : asked;
      },
      refusals: DELETION_REFUSALS,
    });
    if (answer === "deleted") {
      await this.sync.markCopiesDeleted(task);
    }
    if (answer === "unfinished") {
      this.logger.warn(
        "the server could not finish deleting the conversation copies of a returned task",
        { ...task },
      );
    }
  }

  private async forgetUploadsUnlessBack(task: ReturnedFrom): Promise<boolean> {
    if (await this.isBack(task)) {
      return false;
    }
    await this.uploads.deleteOfTask(task);
    return !(await this.isBack(task));
  }

  private async isBack({ taskId, orgId }: ReturnedFrom): Promise<boolean> {
    return (await this.tasks.ownerOf(taskId))?.orgId === orgId;
  }

  private async mayAsk(orgId: string): Promise<boolean> {
    return (
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, CONVERSATION_DELETION_FEATURE)
    );
  }
}
