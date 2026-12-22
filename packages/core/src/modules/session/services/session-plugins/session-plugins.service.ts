import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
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
    private readonly organisation: OrganisationPluginService,
    @Inject(AGENT_PLUGIN_PORT) private readonly agent: AgentPluginPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-plugins" });
  }

  public async plugins(): Promise<SessionPlugins> {
    const [organisation, agent] = await Promise.all([
      this.organisation.currentFolder(),
      this.agentPlugin(),
    ]);
    return {
      folders: [organisation?.path ?? null, agent?.folder ?? null].filter(
        (folder): folder is string => folder !== null,
      ),
      env: agent === null ? {} : { [AGENT_COMMAND_VARIABLE]: agent.command },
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
