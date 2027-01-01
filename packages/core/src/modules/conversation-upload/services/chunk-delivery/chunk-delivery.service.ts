import { Injectable } from "@nestjs/common";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { CHUNK_REFUSALS } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.catalog";
import type { SentConversationChunk } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import type { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { isServerWide } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";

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
      return await this.server.callConversationUploads({
        orgId: upload.orgId,
        send: async (uploads, session) => {
          const put = await uploads.putChunk(session, {
            copyId: upload.copyId,
            conversationId: upload.conversationId,
            sessionId: upload.sessionId,
            taskId: upload.taskId,
            seq: upload.nextSeq,
            start,
            ...packed,
          });
          return put.ok ? { ok: true, value: "stored" } : put;
        },
        refusals: CHUNK_REFUSALS,
      });
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info("a conversation upload waits for the server", {
        conversationId: upload.conversationId,
        err: error,
      });
      return "server-away";
    }
  }

  public async deliverSide(
    { orgId, taskId, copyId }: ConversationUploadAggregate,
    {
      side,
      start,
      raw,
      wholeHash,
    }: {
      side: SideUploadAggregate;
      start: number;
      raw: Uint8Array;
      wholeHash: string | null;
    },
  ): Promise<SentConversationChunk | "server-stops" | "unshared"> {
    const packed = await this.chunks.pack(raw);
    if ((await this.tasks.sharedOwnerOf(taskId))?.orgId !== orgId) {
      return "unshared";
    }
    try {
      return await this.server.offered.callSides({
        orgId,
        send: async (copies, session) => {
          const put = await copies.appendSide(session, {
            ...packed,
            copyId,
            fileId: side.id,
            path: side.path,
            seq: side.nextSeq,
            start,
            wholeHash,
          });
          return put.ok ? { ok: true, value: "stored" } : put;
        },
        refusals: CHUNK_REFUSALS,
      });
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      this.logger.info("a file beside a conversation waits for the server", {
        path: side.path,
        err: error,
      });
      return "server-stops";
    }
  }
}
