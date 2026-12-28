import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import { chunkKeyOf } from "~/conversations/domain/conversation-copy/chunk-key";
import {
  ConversationChunkGoneException,
  ConversationCopyNotFoundException,
} from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ReadOwnConversationChunkQuery } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.query";
import type { ReadOwnConversationChunkResponseDto } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.response.dto";

@QueryHandler(ReadOwnConversationChunkQuery)
@Injectable()
export class ReadOwnConversationChunkQueryHandler implements IQueryHandler<ReadOwnConversationChunkQuery> {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly blobs: BlobStoreService,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props: { memberId, copyId, seq },
  }: ReadOwnConversationChunkQuery): Promise<ReadOwnConversationChunkResponseDto> {
    const organizationId = this.accounts.organizationId();
    const chunk = await this.copies.ownChunk({
      organizationId,
      owner: memberId,
      copyId,
      seq,
    });
    if (chunk === null) {
      throw new ConversationCopyNotFoundException();
    }
    const { hash } = chunk;
    if (hash === null) {
      throw new ConversationChunkGoneException();
    }
    const gzipped = await this.blobs.get(
      chunkKeyOf({ organizationId, copyId, seq, hash }),
    );
    if (gzipped === null) {
      throw new ConversationChunkGoneException();
    }
    return { hash, gzipped };
  }
}
