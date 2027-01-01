import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  DOWNLOADED_CONVERSATION_PORT,
  type DownloadedConversationPort,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import { FileDownloadedConversationAdapter } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/file-downloaded-conversation.adapter";
import { InMemoryDownloadedConversationAdapter } from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/in-memory-downloaded-conversation.adapter";
import { ConversationDownloadService } from "@repo/core/modules/conversation-download/conversation-download.service";
import { ServerCopyDomainService } from "@repo/core/modules/conversation-download/domain/services/server-copy/server-copy.domain-service";
import { BesideDownloadService } from "@repo/core/modules/conversation-download/services/beside-download/beside-download.service";
import { CopyFetchService } from "@repo/core/modules/conversation-download/services/copy-fetch/copy-fetch.service";
import { CoreConversationUploadModule } from "@repo/core/modules/conversation-upload/conversation-upload.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreTaskModule,
    CoreSessionModule,
    CoreConversationUploadModule,
  ],
  providers: [
    {
      provide: DOWNLOADED_CONVERSATION_PORT,
      useFactory: (config: CoreConfigService): DownloadedConversationPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryDownloadedConversationAdapter()
          : new FileDownloadedConversationAdapter({
              root: config.dataPath("downloaded-conversations"),
            }),
      inject: [CoreConfigService],
    },
    ServerCopyDomainService,
    BesideDownloadService,
    CopyFetchService,
    ConversationDownloadService,
  ],
  exports: [ConversationDownloadService],
})
export class CoreConversationDownloadModule {}
