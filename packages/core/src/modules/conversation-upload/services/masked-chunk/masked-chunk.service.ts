import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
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

export type NoChunk = "changed" | "secrets-unreadable";

@Injectable()
export class MaskedChunkService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly secrets: FlowSecretService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async read(
    file: string,
    { start, end, tailStart }: ChunkSpan,
  ): Promise<MaskedChunk | NoChunk> {
    const mask = await this.secrets.byteMask();
    if (mask === null) {
      this.logger.warn(
        "no conversation is sent while the flow secrets cannot be read",
      );
      return "secrets-unreadable";
    }
    const from = Math.max(0, Math.min(start - mask.reach, tailStart));
    const bytes = await this.files.read(file, {
      start: from,
      length: end - from,
    });
    if (bytes.length < end - from) {
      return "changed";
    }
    return {
      raw: mask.bytes(bytes).subarray(start - from),
      tail: bytes.subarray(tailStart - from),
    };
  }
}
