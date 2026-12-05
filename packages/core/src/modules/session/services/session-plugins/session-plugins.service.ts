import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import {
  AGENT_PLUGIN_PORT,
  type AgentPluginPort,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";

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

  public async folders(): Promise<string[]> {
    const [organisation, agent] = await Promise.all([
      this.organisation.folder(),
      this.agentFolder(),
    ]);
    return [organisation?.path ?? null, agent].filter(
      (folder): folder is string => folder !== null,
    );
  }

  private async agentFolder(): Promise<string | null> {
    try {
      return await this.agent.ensure();
    } catch (error) {
      this.logger.warn("the agent plugin could not be written", { err: error });
      return null;
    }
  }
}
