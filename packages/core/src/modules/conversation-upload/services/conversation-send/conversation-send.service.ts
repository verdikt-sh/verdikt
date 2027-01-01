import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import {
  type ByteRange,
  ConversationFollowDomainService,
  type ConversationLimits,
  type FollowStep,
} from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { MaskedChunkService } from "@repo/core/modules/conversation-upload/services/masked-chunk/masked-chunk.service";
import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { SideUploadService } from "@repo/core/modules/conversation-upload/services/side-upload/side-upload.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  CONVERSATION_CHUNK_LARGEST_BYTES,
  CONVERSATION_COPY_LARGEST_BYTES,
} from "@repo/server-contract/conversations.contract";

const LIMITS: ConversationLimits = {
  copyLargestBytes: CONVERSATION_COPY_LARGEST_BYTES,
  chunkLargestBytes: CONVERSATION_CHUNK_LARGEST_BYTES,
};

export type Round = "go-on" | "stop";

export interface SendPace {
  stops(): boolean;
  asked(): void;
}

type Sent = "again" | "changed" | "conflict" | "settled" | "stop";

type Step = FollowStep | { kind: "missing" };

@Injectable()
export class ConversationSendService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly follow: ConversationFollowDomainService,
    private readonly chunks: ConversationChunkDomainService,
    private readonly masked: MaskedChunkService,
    private readonly delivery: ChunkDeliveryService,
    private readonly room: ServerRoomService,
    private readonly sides: SideUploadService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async send(
    upload: ConversationUploadAggregate,
    pace: SendPace,
  ): Promise<Round> {
    let conflicted = false;
    while (
      !pace.stops() &&
      (await this.room.takes(upload.orgId, "conversations"))
    ) {
      const step = await this.stepOf(upload);
      if (step.kind === "caught-up") {
        return this.sides.caughtUp(upload);
      }
      if (step.kind === "missing") {
        await this.change(upload, (at) => upload.missing(at));
        return this.sides.caughtUp(upload);
      }
      if (step.kind === "too-large") {
        await this.change(upload, (at) => upload.tooLarge(at));
        return "go-on";
      }
      if (step.kind === "rewritten") {
        await this.change(upload, (at) => upload.restart(uuidV7(at), at));
        continue;
      }
      const sent = await this.sendChunk(upload, step);
      pace.asked();
      if (sent === "stop") {
        return "stop";
      }
      if (sent === "settled" || sent === "changed") {
        return "go-on";
      }
      if (sent === "conflict") {
        const again = conflicted;
        conflicted = true;
        await this.change(upload, (at) =>
          again
            ? upload.refuse("conflict", at)
            : upload.restart(uuidV7(at), at),
        );
        if (again) {
          return "go-on";
        }
      }
    }
    return "stop";
  }

  private async stepOf(upload: ConversationUploadAggregate): Promise<Step> {
    const size = await this.files.size(upload.file);
    if (size === null) {
      return { kind: "missing" };
    }
    const tail = this.follow.tailToCheck(upload, size);
    const tailHash =
      tail === null
        ? null
        : this.chunks.hashOf(
            await this.files.read(upload.file, {
              start: tail.start,
              length: tail.end - tail.start,
            }),
          );
    return this.follow.next(upload, { size, tailHash, limits: LIMITS });
  }

  private async sendChunk(
    upload: ConversationUploadAggregate,
    { start, end }: ByteRange,
  ): Promise<Sent> {
    if (upload.pendingEnd === null) {
      await this.change(upload, (at) => upload.pending(end, at));
    }
    const tail = this.follow.tailBefore(end);
    const span = { start, end, tailStart: tail.start };
    const chunk = await this.masked.read(upload, span);
    if (chunk === "secrets-unreadable") {
      return "stop";
    }
    if (chunk === "secrets-lost") {
      await this.change(upload, (at) => upload.refuse(chunk, at));
      return "settled";
    }
    if (chunk === "changed" || chunk === "undated") {
      return "changed";
    }
    const answer = await this.delivery.deliver(upload, {
      start,
      raw: chunk.raw,
    });
    if (answer === "never-shared") {
      await this.uploads.delete(upload);
      return "settled";
    }
    if (answer === "task-elsewhere") {
      return "settled";
    }
    if (answer === "stored") {
      const hash = this.chunks.hashOf(chunk.tail);
      await this.change(upload, (at) =>
        upload.stored({ end, tail: { start: tail.start, hash } }, at),
      );
      return "again";
    }
    if (answer === "server-away") {
      return "stop";
    }
    if (answer === "conflict") {
      return answer;
    }
    if (answer === "store-full") {
      this.room.ranOut(upload.orgId, "conversations");
      return "stop";
    }
    await this.change(upload, (at) =>
      answer === "too-large" ? upload.tooLarge(at) : upload.refuse(answer, at),
    );
    return "settled";
  }

  public async change(
    upload: ConversationUploadAggregate,
    apply: (at: Date) => void,
  ): Promise<void> {
    apply(this.clock.now());
    await this.uploads.save(upload);
  }
}
