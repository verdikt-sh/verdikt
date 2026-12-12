import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { AppendConversationChunkCommandHandler } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command-handler";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { CONVERSATIONS_DB } from "~/conversations/database/conversations.tables";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";

@Module({
  imports: [AccountsModule, BlobStoreModule],
  providers: [
    CoreDatabaseModule.provideTables(CONVERSATIONS_DB),
    ConversationCopyRepository,
    ChunkDomainService,
    AppendConversationChunkCommandHandler,
  ],
})
export class ConversationsModule {}
