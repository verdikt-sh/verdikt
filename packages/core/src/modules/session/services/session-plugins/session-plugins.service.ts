import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  AGENT_PLUGIN_PORT,
  type AgentPluginPort,
  type WrittenAgentPlugin,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import { AGENT_COMMAND_VARIABLE } from "@repo/core/modules/session/domain/session/session.types";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface SessionPlugins {
  folders: string[];
  env: Record<string, string>;
  hasCommand: boolean;
}

export interface SessionCommandPath {
  folder: string;
  env: Record<string, string>;
}

@Injectable()
export class SessionPluginsService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(AGENT_PLUGIN_PORT) private readonly agent: AgentPluginPort,
    private readonly shellEnvironment: ShellEnvironmentService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-plugins" });
  }

  public async plugins(): Promise<SessionPlugins> {
    const agent = await this.agentPlugin();
    return agent === null
      ? { folders: [], env: {}, hasCommand: false }
      : {
          folders: [agent.folder],
          env: { [AGENT_COMMAND_VARIABLE]: agent.command },
          hasCommand: agent.commandFolder !== null,
        };
  }

  public async commandEnv(): Promise<Record<string, string>> {
    const agent = await this.agentPlugin();
    return agent === null ? {} : { [AGENT_COMMAND_VARIABLE]: agent.command };
  }

  public async commandPath(): Promise<SessionCommandPath | null> {
    const folder = (await this.agentPlugin())?.commandFolder ?? null;
    if (folder === null) {
      return null;
    }
    await this.shellEnvironment.whenUsable();
    const { PATH = "" } = this.shellEnvironment.agentEnvironment({});
    return {
      folder,
      env: { PATH: PATH === "" ? folder : `${folder}:${PATH}` },
    };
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
