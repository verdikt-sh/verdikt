import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import {
  CLAUDE_CODE_PORT,
  type ClaudeCodePort,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { FakeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { NodeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/node-claude-code.adapter";
import {
  CLAUDE_MODEL_LIST_STORE_PORT,
  type ClaudeModelListStorePort,
} from "@repo/core/modules/claude-code/adapters/claude-model-list-store/claude-model-list-store.port";
import { FileClaudeModelListStoreAdapter } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/file-claude-model-list-store.adapter";
import { InMemoryClaudeModelListStoreAdapter } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/in-memory-claude-model-list-store.adapter";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";
import { FindClaudeCodeQueryHandler } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.query-handler";
import { ListClaudeModelsQueryHandler } from "@repo/core/modules/claude-code/queries/list-claude-models/list-claude-models.query-handler";
import { ClaudeAgentService } from "@repo/core/modules/claude-code/services/claude-agent/claude-agent.service";
import { ClaudeConversationService } from "@repo/core/modules/claude-code/services/claude-conversation/claude-conversation.service";
import { ClaudeLaunchService } from "@repo/core/modules/claude-code/services/claude-launch/claude-launch.service";
import { ClaudeReportService } from "@repo/core/modules/claude-code/services/claude-report/claude-report.service";
import { ModelListService } from "@repo/core/modules/claude-code/services/model-list/model-list.service";
import { ModelReadingService } from "@repo/core/modules/claude-code/services/model-reading/model-reading.service";
import { PrintService } from "@repo/core/modules/claude-code/services/print/print.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";

const MODEL_LIST_FILE = "claude-models.json";

@Module({
  providers: [
    {
      provide: CLAUDE_CODE_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        logging: LoggingService,
      ): ClaudeCodePort =>
        config.getAdapterMode() === "fake"
          ? new FakeClaudeCodeAdapter()
          : new NodeClaudeCodeAdapter(
              processes,
              logging.child({ context: "claude-code" }),
            ),
      inject: [CoreConfigService, ProcessService, LoggingService],
    },
    {
      provide: CLAUDE_MODEL_LIST_STORE_PORT,
      useFactory: (config: CoreConfigService): ClaudeModelListStorePort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryClaudeModelListStoreAdapter()
          : new FileClaudeModelListStoreAdapter({
              path: join(dirname(config.getSqlitePath()), MODEL_LIST_FILE),
            }),
      inject: [CoreConfigService],
    },
    ModelListService,
    ModelReadingService,
    PrintService,
    ClaudeAskDomainService,
    ClaudeLaunchService,
    ClaudeReportService,
    ClaudeConversationService,
    ClaudeAgentService,
    ClaudeCodeService,
    FindClaudeCodeQueryHandler,
    ListClaudeModelsQueryHandler,
  ],
  exports: [ClaudeCodeService],
})
export class CoreClaudeCodeModule {}
