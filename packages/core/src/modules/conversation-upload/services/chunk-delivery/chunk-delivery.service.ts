import { Injectable } from "@nestjs/common";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SentConversationChunk } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const SERVER_WIDE = [
  ServerUnreachableException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerAppTooOldException,
  ServerTooOldException,
];

@Injectable()
export class ChunkDeliveryService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly chunks: ConversationChunkDomainService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async deliver(
    upload: ConversationUploadAggregate,
    { start, raw }: { start: number; raw: Uint8Array },
  ): Promise<
    SentConversationChunk | "never-shared" | "task-elsewhere" | "server-away"
  > {
    const packed = await this.chunks.pack(raw);
    const shared = await this.tasks.sharedOwnerOf(upload.taskId);
    if (shared === null) {
      return "never-shared";
    }
    if (shared.orgId !== upload.orgId) {
      return "task-elsewhere";
    }
    try {
      return await this.server.putConversationChunk({
        orgId: upload.orgId,
        chunk: {
          copyId: upload.copyId,
          conversationId: upload.conversationId,
          sessionId: upload.sessionId,
          taskId: upload.taskId,
          seq: upload.nextSeq,
          start,
          ...packed,
        },
      });
    } catch (error) {
      if (!SERVER_WIDE.some((exception) => error instanceof exception)) {
        throw error;
      }
      this.logger.info("a conversation upload waits for the server", {
        conversationId: upload.conversationId,
        err: error,
      });
      return "server-away";
    }
  }
}
