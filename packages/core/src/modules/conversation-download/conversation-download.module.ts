import { dirname, join } from "node:path";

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
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";

@Module({
  imports: [CoreTaskModule, CoreSessionModule],
  providers: [
    {
      provide: DOWNLOADED_CONVERSATION_PORT,
      useFactory: (config: CoreConfigService): DownloadedConversationPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryDownloadedConversationAdapter()
          : new FileDownloadedConversationAdapter({
              root: join(
                dirname(config.getSqlitePath()),
                "downloaded-conversations",
              ),
            }),
      inject: [CoreConfigService],
    },
    ServerCopyDomainService,
    ConversationDownloadService,
  ],
  exports: [ConversationDownloadService],
})
export class CoreConversationDownloadModule {}
