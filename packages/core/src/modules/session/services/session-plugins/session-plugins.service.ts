import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  AGENT_PLUGIN_PORT,
  type AgentPluginPort,
  type WrittenAgentPlugin,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { AGENT_COMMAND_VARIABLE } from "@repo/core/modules/session/domain/session/session.types";

export interface SessionPlugins {
  folders: string[];
  env: Record<string, string>;
}

@Injectable()
export class SessionPluginsService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(AGENT_PLUGIN_PORT) private readonly agent: AgentPluginPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-plugins" });
  }

  public async plugins(): Promise<SessionPlugins> {
    const agent = await this.agentPlugin();
    return agent === null
      ? { folders: [], env: {} }
      : {
          folders: [agent.folder],
          env: { [AGENT_COMMAND_VARIABLE]: agent.command },
        };
  }

  public async commandEnv(): Promise<Record<string, string>> {
    const agent = await this.agentPlugin();
    return agent === null ? {} : { [AGENT_COMMAND_VARIABLE]: agent.command };
  }

  private async agentPlugin(): Promise<WrittenAgentPlugin | null> {
    try {
      return await this.agent.ensure();
    } catch (error) {
      this.logger.warn("the agent plugin could not be written", { err: error });
      return null;
    }
  }
}
