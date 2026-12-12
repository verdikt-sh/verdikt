import { Injectable, type OnModuleInit } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredConversationsService implements OnModuleInit {
  public constructor(
    private readonly copies: ConversationCopyRepository,
    private readonly pruning: ConversationPruningService,
    private readonly accounts: AccountsService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "conversations",
      preview: (limits) => this.pruning.preview(limits),
      prune: (limits) => this.pruning.prune(limits),
      measure: () => this.copies.stored(this.accounts.organizationId()),
    });
  }
}
