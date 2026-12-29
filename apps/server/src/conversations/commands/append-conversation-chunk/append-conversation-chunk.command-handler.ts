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
  type VersionedHead,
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

function isEmptied({ chunks, prunedChunks }: VersionedHead): boolean {
  return prunedChunks > 0 && prunedChunks === chunks;
}

interface ArrivingChunk {
  copyId: string;
  chunk: NewChunk;
  blob: BlobInput;
}

interface PutChunk extends ArrivingChunk {
  versionBeforePut: string;
  failure: { error: unknown } | null;
}

type Settled =
  | "stored"
  | "already"
  | "conflict"
  | "too-large"
  | "copy-gone"
  | { error: unknown };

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
    private readonly pruning: Pick<
      ConversationPruningService,
      "makeRoom" | "deleteCopy"
    >,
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
    const arriving: ArrivingChunk = {
      copyId: props.copyId,
      chunk,
      blob: {
        key: chunkKeyOf({
          organizationId: chunk.organizationId,
          copyId: props.copyId,
          seq: chunk.seq,
          hash: chunk.hash,
        }),
        bytes: props.gzipped,
      },
    };
    const isStored = policy.keep
      ? await this.store(arriving)
      : await this.skip(arriving);
    if (isStored) {
      await this.makeRoom({
        copyId: props.copyId,
        storedSize: chunk.storedSize,
        policy,
      });
    }
    return { stored: true };
  }

  private skip({ copyId, chunk }: ArrivingChunk): Promise<boolean> {
    return this.copies.withCopy(copyId, async (copy) => {
      if ((await this.admit(copy, chunk)) !== "already") {
        await copy.skipChunk(chunk);
      }
      return false;
    });
  }

  private async store(arriving: ArrivingChunk): Promise<boolean> {
    const { copyId, chunk } = arriving;
    const admitted = await this.copies.withCopy(copyId, (copy) =>
      this.admit(copy, chunk),
    );
    if (admitted === "already") {
      return false;
    }
    const put: PutChunk = {
      ...arriving,
      versionBeforePut: admitted.version,
      failure: await this.failureOf(() => this.write(arriving.blob)),
    };
    const settled = await this.copies.withCopy(copyId, (copy) =>
      this.settle(copy, put),
    );
    if (settled === "copy-gone") {
      await this.eraseGone(copyId);
      throw new ConversationConflictException();
    }
    if (settled === "conflict") {
      throw new ConversationConflictException();
    }
    if (settled === "too-large") {
      throw new ConversationTooLargeException();
    }
    if (typeof settled === "object") {
      throw settled.error;
    }
    return settled === "stored";
  }

  private async settle(copy: LockedCopy, put: PutChunk): Promise<Settled> {
    const { chunk, blob, versionBeforePut, failure } = put;
    const head = await copy.head();
    if (head === null) {
      if (!(await copy.open(chunk))) {
        return this.settle(copy, put);
      }
      await copy.askDeletion(chunk.at);
      return "copy-gone";
    }
    const held = await copy.held(chunk.seq);
    const verdict = this.chunks.judge({ head, claim: chunk, held });
    if (verdict !== "append") {
      if (held?.hash !== chunk.hash) {
        await copy.renewVersion();
        await this.discard(blob.key);
      }
      return verdict === "create" ? "conflict" : verdict;
    }
    if (head.version !== versionBeforePut) {
      await this.write(blob);
    } else if (failure !== null) {
      if (head.chunks === 0) {
        await copy.close();
      }
      return failure;
    } else if (isEmptied(head) && !(await this.blobs.has(blob.key))) {
      await this.write(blob);
    }
    await copy.addChunk(chunk);
    return "stored";
  }

  private async discard(key: string): Promise<void> {
    const failure = await this.failureOf(() => this.blobs.delete(key));
    if (failure !== null) {
      this.logger.warn("the blob of a refused chunk could not be erased", {
        err: failure.error,
      });
    }
  }

  private async eraseGone(copyId: string): Promise<void> {
    const failure = await this.failureOf(() => this.pruning.deleteCopy(copyId));
    if (failure !== null) {
      this.logger.warn("a deleted conversation copy could not be erased", {
        err: failure.error,
      });
    }
  }

  private async failureOf(
    work: () => Promise<void>,
  ): Promise<{ error: unknown } | null> {
    try {
      await work();
      return null;
    } catch (error) {
      return { error };
    }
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
  ): Promise<VersionedHead | "already"> {
    const head = await copy.head();
    const verdict = this.chunks.judge({
      head,
      claim: chunk,
      held: await copy.held(chunk.seq),
    });
    if (verdict === "conflict") {
      throw new ConversationConflictException();
    }
    if (verdict === "too-large") {
      throw new ConversationTooLargeException();
    }
    if (verdict === "already") {
      return verdict;
    }
    if (head === null) {
      await copy.open(chunk);
      return this.admit(copy, chunk);
    }
    return head;
  }
}
