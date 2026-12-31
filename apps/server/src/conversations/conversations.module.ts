import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { BlobStoreModule } from "~/blob-store/blob-store.module";
import { AppendConversationChunkCommandHandler } from "~/conversations/commands/append-conversation-chunk/append-conversation-chunk.command-handler";
import { DeleteConversationCopiesCommandHandler } from "~/conversations/commands/delete-conversation-copies/delete-conversation-copies.command-handler";
import { MarkConversationCopiesMovedCommandHandler } from "~/conversations/commands/mark-conversation-copies-moved/mark-conversation-copies-moved.command-handler";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import { ConversationRoomService } from "~/conversations/conversation-room.service";
import { ConversationsService } from "~/conversations/conversations.service";
import { ConversationCopyRepository } from "~/conversations/database/conversation-copy.repository";
import { CONVERSATION_COPY_REPOSITORY } from "~/conversations/database/conversation-copy.repository.port";
import { ConversationPruningRepository } from "~/conversations/database/conversation-pruning.repository";
import { CONVERSATION_PRUNING_REPOSITORY } from "~/conversations/database/conversation-pruning.repository.port";
import { CONVERSATIONS_DB } from "~/conversations/database/conversations.tables";
import { ChunkDomainService } from "~/conversations/domain/services/chunk/chunk.domain-service";
import { ListOwnConversationCopiesQueryHandler } from "~/conversations/queries/list-own-conversation-copies/list-own-conversation-copies.query-handler";
import { ListOwnSideFilesQueryHandler } from "~/conversations/queries/list-own-side-files/list-own-side-files.query-handler";
import { ReadOwnConversationChunkQueryHandler } from "~/conversations/queries/read-own-conversation-chunk/read-own-conversation-chunk.query-handler";
import { StoredConversationsService } from "~/conversations/stored-conversations.service";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [AccountsModule, BlobStoreModule, StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(CONVERSATIONS_DB),
    {
      provide: CONVERSATION_COPY_REPOSITORY,
      useClass: ConversationCopyRepository,
    },
    {
      provide: CONVERSATION_PRUNING_REPOSITORY,
      useClass: ConversationPruningRepository,
    },
    ConversationPruningService,
    ConversationRoomService,
    ConversationsService,
    StoredConversationsService,
    ChunkDomainService,
    AppendConversationChunkCommandHandler,
    DeleteConversationCopiesCommandHandler,
    MarkConversationCopiesMovedCommandHandler,
    ListOwnConversationCopiesQueryHandler,
    ListOwnSideFilesQueryHandler,
    ReadOwnConversationChunkQueryHandler,
  ],
  exports: [ConversationsService],
})
export class ConversationsModule {}
