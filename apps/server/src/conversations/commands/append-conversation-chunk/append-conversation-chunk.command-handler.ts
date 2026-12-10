import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { AppendConversationChunkCommand } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command";
import type { AppendConversationChunkResponseDto } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.response.dto";
import {
  ConversationCopyRepository,
  type LockedCopy,
  type NewChunk,
} from "~/conversations/database/conversation-copy.repository";
import { chunkKeyOf } from "~/conversations/domain/conversation-copy/chunk-key";
import {
  ConversationConflictException,
  ConversationHashMismatchException,
  ConversationStoreFullException,
  ConversationTooLargeException,
} from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";

@CommandHandler(AppendConversationChunkCommand)
@Injectable()
export class AppendConversationChunkCommandHandler implements ICommandHandler<AppendConversationChunkCommand> {
  public constructor(
    private readonly blobs: BlobStoreService,
    private readonly copies: ConversationCopyRepository,
    private readonly chunks: ChunkDomainService,
    private readonly accounts: AccountsService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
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
    const verdict = await this.copies.withCopy(props.copyId, (copy) =>
      this.admit(copy, chunk),
    );
    if (verdict === "already") {
      return { stored: true };
    }
    await this.blobs.put({
      key: chunkKeyOf({
        organizationId: chunk.organizationId,
        copyId: props.copyId,
        seq: chunk.seq,
        hash: chunk.hash,
      }),
      bytes: props.gzipped,
    });
    await this.copies.withCopy(props.copyId, (copy) =>
      this.append(copy, chunk),
    );
    return { stored: true };
  }

  private async append(copy: LockedCopy, chunk: NewChunk): Promise<void> {
    const verdict = await this.admit(copy, chunk);
    if (verdict === "already") {
      return;
    }
    if (verdict === "create" && !(await copy.open(chunk))) {
      return this.append(copy, chunk);
    }
    await copy.addChunk(chunk);
  }

  private async admit(
    copy: LockedCopy,
    chunk: NewChunk,
  ): Promise<"create" | "append" | "already"> {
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
    if (verdict === "already") {
      return verdict;
    }
    const kept = await copy.keptBytes(chunk.organizationId);
    const cap = this.config.getConversationsMaxBytes();
    if (!this.chunks.hasRoom({ kept, storedSize: chunk.storedSize, cap })) {
      throw new ConversationStoreFullException();
    }
    return verdict;
  }
}
