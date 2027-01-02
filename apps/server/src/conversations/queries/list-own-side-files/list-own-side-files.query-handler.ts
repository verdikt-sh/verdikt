import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import { ConversationCopyNotFoundException } from "~/conversations/domain/conversation-copy/conversation-copy.exceptions";
import { ListOwnSideFilesQuery } from "~/conversations/queries/list-own-side-files/list-own-side-files.query";
import type { ListOwnSideFilesResponseDto } from "~/conversations/queries/list-own-side-files/list-own-side-files.response.dto";

@QueryHandler(ListOwnSideFilesQuery)
@Injectable()
export class ListOwnSideFilesQueryHandler implements IQueryHandler<ListOwnSideFilesQuery> {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props: { memberId, copyId, cursor, limit },
  }: ListOwnSideFilesQuery): Promise<ListOwnSideFilesResponseDto> {
    const own = {
      organizationId: this.accounts.organizationId(),
      owner: memberId,
      copyId,
    };
    if ((await this.copies.namesOfMain(own)) === null) {
      throw new ConversationCopyNotFoundException();
    }
    const found = await this.copies.listOwnSideFiles({
      ...own,
      before: cursor,
      limit: limit + 1,
    });
    const files = found.slice(0, limit);
    return {
      files,
      nextCursor: found.length > limit ? (files.at(-1)?.id ?? null) : null,
    };
  }
}
