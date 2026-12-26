import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import { InMemoryConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/in-memory-conversation-file.adapter";
import { NodeConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/node-conversation-file.adapter";
import { CONVERSATION_UPLOAD_DB } from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import { ConversationUploadRepository } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository";
import { CONVERSATION_UPLOAD_REPOSITORY } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import { ConversationFollowDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { ConversationBeginningService } from "@repo/core/modules/conversation-upload/services/conversation-beginning/conversation-beginning.service";
import { ConversationUploadService } from "@repo/core/modules/conversation-upload/services/conversation-upload/conversation-upload.service";
import { CopyDeletionService } from "@repo/core/modules/conversation-upload/services/copy-deletion/copy-deletion.service";
import { MaskedChunkService } from "@repo/core/modules/conversation-upload/services/masked-chunk/masked-chunk.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [CoreTaskModule, CoreSessionModule, CoreFlowSecretModule],
  providers: [
    CoreDatabaseModule.provideTables(CONVERSATION_UPLOAD_DB),
    {
      provide: CONVERSATION_UPLOAD_REPOSITORY,
      useClass: ConversationUploadRepository,
    },
    {
      provide: CONVERSATION_FILE_PORT,
      useFactory: (config: CoreConfigService): ConversationFilePort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryConversationFileAdapter()
          : new NodeConversationFileAdapter(),
      inject: [CoreConfigService],
    },
    ConversationFollowDomainService,
    ConversationChunkDomainService,
    ConversationBeginningService,
    MaskedChunkService,
    ChunkDeliveryService,
    CopyDeletionService,
    ConversationUploadService,
  ],
})
export class CoreConversationUploadModule {}
