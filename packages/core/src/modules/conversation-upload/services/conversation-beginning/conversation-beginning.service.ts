import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { SessionService } from "@repo/core/modules/session/session.service";

const HEAD_BYTES = 256 * 1024;

const WRITTEN_AT = /"timestamp"\s*:\s*"([^"]+)"/gu;

export type ConversationBeginning = "after" | "before" | "unknown";

@Injectable()
export class ConversationBeginningService {
  public constructor(
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly sessions: SessionService,
  ) {}

  public async comparedTo(
    instant: Date,
    upload: ConversationUploadAggregate,
  ): Promise<ConversationBeginning> {
    const conversations = await this.sessions.conversationsOf(upload.taskId);
    const beginnings = [
      upload.createdAt,
      ...conversations
        .filter(
          ({ sessionId, conversationId }) =>
            conversationId === upload.conversationId ||
            sessionId === upload.sessionId,
        )
        .map(({ begunAt }) => begunAt),
      await this.firstWritten(upload.file),
    ];
    if (beginnings.some((begunAt) => begunAt !== null && begunAt <= instant)) {
      return "before";
    }
    return beginnings.includes(null) ? "unknown" : "after";
  }

  private async firstWritten(file: string): Promise<Date | null> {
    if ((await this.files.size(file)) === null) {
      return null;
    }
    const head = await this.files.read(file, { start: 0, length: HEAD_BYTES });
    const instants = [
      ...Buffer.from(head).toString("utf8").matchAll(WRITTEN_AT),
    ]
      .map(([, at]) => Date.parse(at ?? ""))
      .filter((at) => !Number.isNaN(at));
    return instants.length === 0 ? null : new Date(Math.min(...instants));
  }
}
