import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentChoice,
  AgentEffort,
  AgentProviderPort,
  AgentSessionLaunch,
  AgentStart,
  AgentStartConversation,
  ReadyAgent,
  SessionPlace,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  GROK_PORT,
  GrokMissingException,
  GrokModelNotListedException,
  type GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  GROK_TOKEN_SOURCE,
  type GrokTokenSourcePort,
} from "@repo/core/modules/grok/adapters/token-source/grok-token-source.port";
import { GROK_AGENT } from "@repo/core/modules/grok/domain/grok-agent/grok-agent.catalog";
import { GROK_PRICES } from "@repo/core/modules/grok/domain/grok-price/grok-price.catalog";
import { GrokConversationService } from "@repo/core/modules/grok/services/grok-conversation/grok-conversation.service";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";
import { GrokInstallationService } from "@repo/core/modules/grok/services/grok-installation/grok-installation.service";
import { GrokLaunchService } from "@repo/core/modules/grok/services/grok-launch/grok-launch.service";
import { GrokPrintService } from "@repo/core/modules/grok/services/grok-print/grok-print.service";
import { GrokReportService } from "@repo/core/modules/grok/services/grok-report/grok-report.service";
import { GrokStepService } from "@repo/core/modules/grok/services/grok-step/grok-step.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { effortUsedOf } from "@repo/sdk/start-choice";

const MODELS_WAIT_MS = 3000;

@Injectable()
export class GrokService {
  public constructor(
    @Inject(GROK_PORT) private readonly port: GrokPort,
    @Inject(GROK_TOKEN_SOURCE) private readonly tokens: GrokTokenSourcePort,
    private readonly homes: GrokHomeService,
    private readonly installation: GrokInstallationService,
    private readonly launches: GrokLaunchService,
    private readonly status: GrokReportService,
    private readonly conversation: GrokConversationService,
    private readonly print: GrokPrintService,
    private readonly steps: GrokStepService,
    private readonly logger: LoggingService,
  ) {}

  public locate(): Promise<string | null> {
    return this.installation.locate();
  }

  public async required(): Promise<string> {
    return this.present(await this.locate());
  }

  public home(): string {
    return this.homes.path();
  }

  public agent(): AgentProviderPort {
    return {
      description: GROK_AGENT,
      find: () => this.installation.find(),
      models: { list: ({ fresh }) => this.installation.list(fresh) },
      sessions: {
        prepare: (choice) => this.ready(choice),
        status: this.status,
        conversation: this.conversation,
        resumes: true,
        locksFolder: false,
        commandDoor: "loopback",
        skills: {
          sign: "/",
          source: {
            from: "agent",
            list: (folder) => this.installation.skillsIn(folder),
          },
        },
        steps: {
          locksFolder: true,
          refusalIn: (place, conversation) =>
            this.refusalIn(place, conversation),
        },
      },
      signIn: {
        command: "grok login",
        state: () => this.installation.signInState(),
      },
      print: this.print,
      cost: { tokens: this.tokens, prices: GROK_PRICES },
    };
  }

  private present<Found>(found: Found | null): Found {
    if (found === null) {
      throw new GrokMissingException("no grok on the PATH", {
        metadata: { agent: GROK_AGENT.label },
      });
    }
    return found;
  }

  private async ready(choice: AgentChoice): Promise<ReadyAgent> {
    const { path, version } = this.present(await this.installation.find());
    const effort = await this.effortOf(path, choice);
    return {
      version,
      effort,
      launch: (start) => this.launch(path, { start, effort }),
    };
  }

  private async effortOf(
    path: string,
    { model, effort }: AgentChoice,
  ): Promise<AgentEffort | null> {
    if (model === AGENT_DEFAULT_MODEL) {
      return null;
    }
    const listed = await this.modelsInTime(path);
    if (listed === null) {
      return effort;
    }
    const row = listed.find(({ value }) => value === model) ?? null;
    if (row === null) {
      throw new GrokModelNotListedException(
        "the list Grok gave does not hold this model",
        { metadata: { agent: GROK_AGENT.label, model } },
      );
    }
    return effortUsedOf(effort, row);
  }

  private async modelsInTime(
    path: string,
  ): ReturnType<GrokInstallationService["modelsOf"]> {
    const late = Promise.withResolvers<null>();
    const timer = setTimeout(late.resolve, MODELS_WAIT_MS, null);
    try {
      return await Promise.race([
        this.installation.modelsOf(path),
        late.promise,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async launch(
    command: string,
    { start, effort }: { start: AgentStart; effort: AgentEffort | null },
  ): Promise<AgentSessionLaunch> {
    if (start.playsStepPrompt) {
      await this.steps.requireSandbox(start);
    }
    const variable = start.hooks?.commandVariable ?? null;
    const plugin = variable === null ? null : await this.pluginOf(variable);
    const serversFolder =
      start.mcpConfig === null && !start.playsStepPrompt
        ? null
        : await this.steps.serversFolderOf(command, start);
    return {
      command,
      args: this.launches.argumentsOf(start, {
        pluginFolder: plugin,
        serversFolder,
      }),
      env: this.launches.environmentOf(
        { model: start.model, effort },
        start.permissionMode,
      ),
      tellsStatus: plugin !== null,
    };
  }

  private async pluginOf(variable: string): Promise<string | null> {
    try {
      return await this.port.keepHooks(this.launches.hooksOf(variable));
    } catch (error) {
      this.logger.warn("a Grok session starts without its hooks", { error });
      return null;
    }
  }

  private async refusalIn(
    place: SessionPlace,
    conversation: AgentStartConversation,
  ): Promise<string | null> {
    const executable = await this.installation.locate();
    return executable === null
      ? null
      : this.steps.refusalIn(place, { executable, conversation });
  }
}
