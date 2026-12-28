import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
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
import { ClaudeTokenSourceAdapter } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.adapter";
import { CLAUDE_TOKEN_SOURCE } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.port";
import { InMemoryClaudeTokenSourceAdapter } from "@repo/core/modules/claude-code/adapters/token-source/in-memory-claude-token-source.adapter";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";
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
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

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
    {
      provide: CLAUDE_TOKEN_SOURCE,
      useFactory: (
        config: CoreConfigService,
        shell: ShellEnvironmentService,
      ): AgentTokenSource =>
        config.getAdapterMode() === "fake"
          ? new InMemoryClaudeTokenSourceAdapter()
          : new ClaudeTokenSourceAdapter(shell),
      inject: [CoreConfigService, ShellEnvironmentService],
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
  ],
  exports: [ClaudeCodeService],
})
export class CoreClaudeCodeModule {}
