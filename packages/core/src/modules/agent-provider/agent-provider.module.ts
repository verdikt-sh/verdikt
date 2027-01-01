import { Module, type Type } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { ListedAgent } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import { FindAgentQueryHandler } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.query-handler";
import { ListAgentModelsQueryHandler } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.query-handler";
import { ListAgentsQueryHandler } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.query-handler";
import { ReadAgentSignInQueryHandler } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.query-handler";
import { AgentFolderService } from "@repo/core/modules/agent-provider/services/agent-folder/agent-folder.service";
import { DefaultAgentService } from "@repo/core/modules/agent-provider/services/default-agent/default-agent.service";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { CoreCodexModule } from "@repo/core/modules/codex/codex.module";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreGrokModule } from "@repo/core/modules/grok/grok.module";
import { GrokService } from "@repo/core/modules/grok/grok.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";

interface AgentModule {
  module: Type;
  service: Type<{ agent(): AgentProviderPort }>;
}

const AGENTS: Readonly<Record<ListedAgent, AgentModule>> = {
  claude: { module: CoreClaudeCodeModule, service: ClaudeCodeService },
  codex: { module: CoreCodexModule, service: CodexService },
  grok: { module: CoreGrokModule, service: GrokService },
};

@Module({
  imports: [
    ...Object.values(AGENTS).map(({ module }) => module),
    CoreDeviceStorageModule,
    CorePreferenceModule,
  ],
  providers: [
    {
      provide: AGENT_PROVIDERS,
      useFactory: (
        ...services: { agent(): AgentProviderPort }[]
      ): AgentProviderPort[] => services.map((service) => service.agent()),
      inject: Object.values(AGENTS).map(({ service }) => service),
    },
    AgentFolderService,
    DefaultAgentService,
    AgentProviderService,
    ListAgentsQueryHandler,
    FindAgentQueryHandler,
    ListAgentModelsQueryHandler,
    ReadAgentSignInQueryHandler,
  ],
  exports: [AgentProviderService],
})
export class CoreAgentProviderModule {}
