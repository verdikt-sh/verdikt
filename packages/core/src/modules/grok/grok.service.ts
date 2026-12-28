import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentChoice,
  AgentEffort,
  AgentLaunch,
  AgentProviderPort,
  AgentSessionLaunch,
  AgentStart,
  AgentStartConversation,
  AgentUnattendedRun,
  ClosingMessageReading,
  EndedRun,
  ReadyAgent,
  UnattendedPlace,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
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
import { GrokStartDomainService } from "@repo/core/modules/grok/domain/services/grok-start/grok-start.domain-service";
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

const NO_FORK_WITHOUT_HOOKS =
  "Verdikt could not follow the forked conversation of Grok, so this step did not start: retry it, or give it session: new.";

const UNTRUSTED_FOLDER =
  "Grok does not trust this folder, so this step runs without the project's own instructions, such as AGENTS.md: to have them read, run `grok --trust` once in the main folder of the repository.";

@Injectable()
export class GrokService {
  public constructor(
    @Inject(GROK_PORT) private readonly port: GrokPort,
    @Inject(GROK_TOKEN_SOURCE) private readonly tokens: GrokTokenSourcePort,
    private readonly starts: GrokStartDomainService,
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
      },
      unattended: {
        start: (run) => this.start(run),
        closingMessage: (run) => this.closingMessage(run),
        discard: () => Promise.resolve(),
        confinesOf: (mode) => this.starts.confinesOf(mode),
        refusalIn: (place, conversation) => this.refusalIn(place, conversation),
        noticeIn: (place) => this.noticeIn(place),
        runsCommand: false,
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
    const variable = start.hooks?.commandVariable ?? null;
    const plugin = variable === null ? null : await this.pluginOf(variable);
    const serversFolder =
      start.mcpConfig === null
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

  private async start(run: AgentUnattendedRun): Promise<AgentLaunch> {
    const command = this.present(await this.installation.locate());
    await this.steps.requireSandbox(run);
    const variable = run.hooks?.commandVariable ?? null;
    const [pluginFolder, serversFolder] = await Promise.all([
      variable === null ? null : this.pluginOf(variable),
      this.steps.serversFolderOf(command, run),
    ]);
    if (pluginFolder === null && run.conversation.kind === "fork") {
      throw new AgentCannotPlayStepException(NO_FORK_WITHOUT_HOOKS);
    }
    return {
      command,
      args: this.starts.argumentsOf(run, { pluginFolder, serversFolder }),
      env: this.launches.settingsOf(run),
    };
  }

  private async refusalIn(
    place: UnattendedPlace,
    conversation: AgentStartConversation,
  ): Promise<string | null> {
    const executable = await this.installation.locate();
    return executable === null
      ? null
      : this.steps.refusalIn(place, { executable, conversation });
  }

  private async noticeIn({
    folder,
    accountEnv: env,
  }: UnattendedPlace): Promise<string | null> {
    const path = await this.installation.locate();
    return path !== null &&
      (await this.port.skipsInstructions(path, { folder, env }))
      ? UNTRUSTED_FOLDER
      : null;
  }

  private async closingMessage(run: EndedRun): Promise<ClosingMessageReading> {
    return this.starts.closingMessageOf(await this.lastReplyOf(run));
  }

  private async lastReplyOf({
    conversationId,
    conversationsFolder,
  }: EndedRun): Promise<string | null> {
    try {
      const lines = await this.port.conversationLines(
        conversationsFolder ?? this.conversation.folder(),
        conversationId,
      );
      return lines === null ? null : this.conversation.lastReplyIn(lines);
    } catch (error) {
      this.logger.warn(
        "the closing message of a Grok session could not be read",
        { sessionId: conversationId, error },
      );
      return null;
    }
  }
}
