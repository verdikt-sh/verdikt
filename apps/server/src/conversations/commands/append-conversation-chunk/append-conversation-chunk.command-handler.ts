import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import type { BlobInput } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { AppendConversationChunkCommand } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command";
import type { AppendConversationChunkResponseDto } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.response.dto";
import {
  type ArrivedChunk,
  ConversationPruningService,
} from "~/conversations/conversation-pruning.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type LockedCopy,
  type NewChunk,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import { chunkKeyOf } from "~/conversations/domain/conversation-copy/chunk-key";
import {
  ConversationConflictException,
  ConversationHashMismatchException,
  ConversationStoreFullException,
  ConversationTooLargeException,
} from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";
import { StorageService } from "~/storage/storage.service";

function isOutOfSpace(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOSPC";
}

@CommandHandler(AppendConversationChunkCommand)
@Injectable()
export class AppendConversationChunkCommandHandler implements ICommandHandler<AppendConversationChunkCommand> {
  public constructor(
    private readonly blobs: BlobStoreService,
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly chunks: ChunkDomainService,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "policyOf">,
    @Inject(ConversationPruningService)
    private readonly pruning: Pick<ConversationPruningService, "makeRoom">,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "warn">,
  ) {}

  public async execute({
    props,
  }: AppendConversationChunkCommand): Promise<AppendConversationChunkResponseDto> {
    const read = await this.chunks.read(props);
    if (read === "too-large") {
      throw new ConversationTooLargeException();
    }
    if (read === "hash-mismatch") {
      throw new ConversationHashMismatchException();
    }
    const chunk: NewChunk = {
      organizationId: this.accounts.organizationId(),
      owner: props.memberId,
      taskId: props.taskId,
      sessionId: props.sessionId,
      conversationId: props.conversationId,
      seq: props.seq,
      start: props.start,
      rawSize: read.rawSize,
      storedSize: props.gzipped.length,
      hash: props.hash,
      at: this.clock.now(),
    };
    const policy = await this.storage.policyOf("conversations");
    const isStored = await this.copies.withCopy(props.copyId, async (copy) => {
      if ((await this.admit(copy, chunk)) === "already") {
        return false;
      }
      if (!policy.keep) {
        await copy.skipChunk(chunk);
        return false;
      }
      await this.write({
        key: chunkKeyOf({
          organizationId: chunk.organizationId,
          copyId: props.copyId,
          seq: chunk.seq,
          hash: chunk.hash,
        }),
        bytes: props.gzipped,
      });
      await copy.addChunk(chunk);
      return true;
    });
    if (isStored) {
      await this.makeRoom({
        copyId: props.copyId,
        storedSize: chunk.storedSize,
        policy,
      });
    }
    return { stored: true };
  }

  private async write(blob: BlobInput): Promise<void> {
    const disk = await this.blobs.capacity();
    if (disk !== null && disk.free < blob.bytes.length) {
      throw new ConversationStoreFullException();
    }
    try {
      await this.blobs.put(blob);
    } catch (error) {
      throw isOutOfSpace(error) ? new ConversationStoreFullException() : error;
    }
  }

  private async makeRoom(arrived: ArrivedChunk): Promise<void> {
    try {
      await this.pruning.makeRoom(arrived);
    } catch (error) {
      this.logger.warn("the oldest conversations could not be pruned", {
        err: error,
      });
    }
  }

  private async admit(
    copy: LockedCopy,
    chunk: NewChunk,
  ): Promise<"append" | "already"> {
    const verdict = this.chunks.judge({
      head: await copy.head(),
      claim: chunk,
      held: await copy.held(chunk.seq),
    });
    if (verdict === "conflict") {
      throw new ConversationConflictException();
    }
    if (verdict === "too-large") {
      throw new ConversationTooLargeException();
    }
    if (verdict === "create") {
      return (await copy.open(chunk)) ? "append" : this.admit(copy, chunk);
    }
    return verdict;
  }
}
