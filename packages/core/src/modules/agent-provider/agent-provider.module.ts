import { Module, type Type } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { AgentName } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import { CoreClaudeCodeModule } from "@repo/core/modules/claude-code/claude-code.module";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { CoreCodexModule } from "@repo/core/modules/codex/codex.module";
import { CodexService } from "@repo/core/modules/codex/codex.service";

interface AgentModule {
  module: Type;
  service: Type<{ agent(): AgentProviderPort }>;
}

const AGENTS: Readonly<Record<AgentName, AgentModule>> = {
  claude: { module: CoreClaudeCodeModule, service: ClaudeCodeService },
  codex: { module: CoreCodexModule, service: CodexService },
};

@Module({
  imports: Object.values(AGENTS).map(({ module }) => module),
  providers: [
    {
      provide: AGENT_PROVIDERS,
      useFactory: (
        ...services: { agent(): AgentProviderPort }[]
      ): AgentProviderPort[] => services.map((service) => service.agent()),
      inject: Object.values(AGENTS).map(({ service }) => service),
    },
    AgentProviderService,
  ],
  exports: [AgentProviderService],
})
export class CoreAgentProviderModule {}
