import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { ConversationBeginningService } from "@repo/core/modules/conversation-upload/services/conversation-beginning/conversation-beginning.service";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface ChunkSpan {
  start: number;
  end: number;
  tailStart: number;
}

export interface MaskedChunk {
  raw: Uint8Array;
  tail: Uint8Array;
}

export type NoChunk =
  | "changed"
  | "secrets-lost"
  | "secrets-unreadable"
  | "undated";

@Injectable()
export class MaskedChunkService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly secrets: FlowSecretService,
    private readonly beginnings: ConversationBeginningService,
    private readonly places: MaskedPlacesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async read(
    upload: ConversationUploadAggregate,
    { start, end, tailStart }: ChunkSpan,
  ): Promise<MaskedChunk | NoChunk> {
    if ((await this.places.recall(upload, { beside: false })) === "lost") {
      return "secrets-lost";
    }
    const mask = await this.secrets.byteMask();
    if (mask === null) {
      this.logger.warn(
        "no conversation is sent while the flow secrets cannot be read",
      );
      return "secrets-unreadable";
    }
    const begun =
      mask.since === null
        ? "after"
        : await this.beginnings.comparedTo(mask.since, upload);
    if (begun === "unknown") {
      return "undated";
    }
    if (begun === "before") {
      this.logger.info(
        "a conversation begun before the flow secrets were lost stays on this device",
        { conversationId: upload.conversationId },
      );
      return "secrets-lost";
    }
    const from = Math.max(0, Math.min(start - mask.reach, tailStart));
    const bytes = await this.files.read(upload.file, {
      start: from,
      length: end - from,
    });
    if (bytes.length < end - from) {
      this.logger.info("a conversation file changed while it was read", {
        conversationId: upload.conversationId,
      });
      return "changed";
    }
    return {
      raw: mask.bytes(bytes).subarray(start - from),
      tail: bytes.subarray(tailStart - from),
    };
  }
}
