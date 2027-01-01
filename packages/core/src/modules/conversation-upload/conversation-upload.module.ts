import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import { InMemoryConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/in-memory-conversation-file.adapter";
import { NodeConversationFileAdapter } from "@repo/core/modules/conversation-upload/adapters/conversation-file/node-conversation-file.adapter";
import { CoreConversationUploadService } from "@repo/core/modules/conversation-upload/conversation-upload.service";
import { CONVERSATION_UPLOAD_DB } from "@repo/core/modules/conversation-upload/database/conversation-upload.tables";
import { ConversationUploadRepository } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository";
import { CONVERSATION_UPLOAD_REPOSITORY } from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { MaskedPlacesRepository } from "@repo/core/modules/conversation-upload/database/masked-places/masked-places.repository";
import { MASKED_PLACES_REPOSITORY } from "@repo/core/modules/conversation-upload/database/masked-places/masked-places.repository.port";
import { SideUploadRepository } from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository";
import { SIDE_UPLOAD_REPOSITORY } from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import { ConversationChunkDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-chunk/conversation-chunk.domain-service";
import { ConversationFollowDomainService } from "@repo/core/modules/conversation-upload/domain/services/conversation-follow/conversation-follow.domain-service";
import { MaskedPiecesDomainService } from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import { MaskedPlaceDomainService } from "@repo/core/modules/conversation-upload/domain/services/masked-place/masked-place.domain-service";
import { PastPaceDomainService } from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import { SentBytesDomainService } from "@repo/core/modules/conversation-upload/domain/services/sent-bytes/sent-bytes.domain-service";
import { ChunkDeliveryService } from "@repo/core/modules/conversation-upload/services/chunk-delivery/chunk-delivery.service";
import { ConversationBeginningService } from "@repo/core/modules/conversation-upload/services/conversation-beginning/conversation-beginning.service";
import { ConversationPastService } from "@repo/core/modules/conversation-upload/services/conversation-past/conversation-past.service";
import { ConversationSendService } from "@repo/core/modules/conversation-upload/services/conversation-send/conversation-send.service";
import { ConversationUploadService } from "@repo/core/modules/conversation-upload/services/conversation-upload/conversation-upload.service";
import { CopyDeletionService } from "@repo/core/modules/conversation-upload/services/copy-deletion/copy-deletion.service";
import { MaskedChunkService } from "@repo/core/modules/conversation-upload/services/masked-chunk/masked-chunk.service";
import { MaskedPlacesService } from "@repo/core/modules/conversation-upload/services/masked-places/masked-places.service";
import { PastSendService } from "@repo/core/modules/conversation-upload/services/past-send/past-send.service";
import { ReadBackService } from "@repo/core/modules/conversation-upload/services/read-back/read-back.service";
import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { SideDueService } from "@repo/core/modules/conversation-upload/services/side-due/side-due.service";
import { SidePastService } from "@repo/core/modules/conversation-upload/services/side-past/side-past.service";
import { SideSecretService } from "@repo/core/modules/conversation-upload/services/side-secret/side-secret.service";
import { SideUploadService } from "@repo/core/modules/conversation-upload/services/side-upload/side-upload.service";
import { UnsentConversationService } from "@repo/core/modules/conversation-upload/services/unsent-conversation/unsent-conversation.service";
import { WantedSendService } from "@repo/core/modules/conversation-upload/services/wanted-send/wanted-send.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreTaskModule,
    CoreSessionModule,
    CoreFlowSecretModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(CONVERSATION_UPLOAD_DB),
    {
      provide: CONVERSATION_UPLOAD_REPOSITORY,
      useClass: ConversationUploadRepository,
    },
    { provide: MASKED_PLACES_REPOSITORY, useClass: MaskedPlacesRepository },
    { provide: SIDE_UPLOAD_REPOSITORY, useClass: SideUploadRepository },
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
    ConversationPastService,
    ConversationSendService,
    PastSendService,
    WantedSendService,
    ConversationUploadService,
    UnsentConversationService,
    MaskedPiecesDomainService,
    SideSecretService,
    MaskedPlaceDomainService,
    MaskedPlacesService,
    ServerRoomService,
    PastPaceDomainService,
    SidePastService,
    SideDueService,
    SideUploadService,
    ConversationUploadService,
    SentBytesDomainService,
    ReadBackService,
    CoreConversationUploadService,
  ],
  exports: [CoreConversationUploadService],
})
export class CoreConversationUploadModule {}
