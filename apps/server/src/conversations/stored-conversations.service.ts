import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import {
  CONVERSATION_COPY_REPOSITORY,
  type ConversationCopyRepositoryPort,
} from "~/conversations/database/conversation-copy.repository.port";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredConversationsService implements OnModuleInit {
  public constructor(
    @Inject(CONVERSATION_COPY_REPOSITORY)
    private readonly copies: ConversationCopyRepositoryPort,
    private readonly pruning: ConversationPruningService,
    private readonly accounts: AccountsService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "conversations",
      shares: () => this.copies.shares(this.accounts.organizationId()),
      preview: (limits) => this.pruning.preview(limits),
      prune: (limits, onDeleted) => this.pruning.prune(limits, onDeleted),
      measure: () => this.copies.stored(this.accounts.organizationId()),
    });
  }
}
