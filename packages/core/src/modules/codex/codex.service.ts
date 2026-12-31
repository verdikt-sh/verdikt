import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type {
  AgentChoice,
  AgentEffort,
  AgentModelList,
  AgentProviderPort,
  AgentSessionLaunch,
  AgentStart,
  AgentStartConversation,
  AgentTokenSource,
  ReadyAgent,
  SessionPlace,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AGENT_COMMAND_VARIABLE,
  AGENT_DEFAULT_MODEL,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { CodexListedModel } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  CODEX_PORT,
  CodexMissingException,
  CodexModelNotListedException,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { CODEX_TOKEN_SOURCE } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.port";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import { CODEX_PRICES } from "@repo/core/modules/codex/domain/codex-price/codex-price.catalog";
import { CodexSpeedDomainService } from "@repo/core/modules/codex/domain/services/codex-speed/codex-speed.domain-service";
import { CodexConversationService } from "@repo/core/modules/codex/services/codex-conversation/codex-conversation.service";
import { CodexHomeService } from "@repo/core/modules/codex/services/codex-home/codex-home.service";
import { CodexInstallationService } from "@repo/core/modules/codex/services/codex-installation/codex-installation.service";
import {
  CodexLaunchService,
  type TrustedHooks,
} from "@repo/core/modules/codex/services/codex-launch/codex-launch.service";
import { CodexPrintService } from "@repo/core/modules/codex/services/codex-print/codex-print.service";
import { CodexReportService } from "@repo/core/modules/codex/services/codex-report/codex-report.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { effortUsedOf } from "@repo/sdk/start-choice";

const ANSWER_WAIT_MS = 3000;
const STEP_ANSWER_WAIT_MS = 20_000;

const SETTINGS_UNREAD =
  "Codex did not tell Verdikt its settings in time, so this step did not start: retry the step.";

const BEGAN_ANOTHER_WAY =
  "Retry the step, or start the flow again when the step goes on from the one before it. This conversation began in an earlier version of Verdikt, which played the steps of Codex another way, so this step cannot go on from it.";

interface PreparedLaunch {
  start: AgentStart;
  effort: AgentEffort | null;
  listed: readonly CodexListedModel[] | null;
  fastMode: boolean;
}

@Injectable()
export class CodexService implements OnApplicationBootstrap {
  public constructor(
    @Inject(CODEX_PORT) private readonly port: CodexPort,
    @Inject(CODEX_TOKEN_SOURCE) private readonly tokens: AgentTokenSource,
    private readonly installation: CodexInstallationService,
    private readonly launches: CodexLaunchService,
    private readonly speeds: CodexSpeedDomainService,
    private readonly status: CodexReportService,
    private readonly conversation: CodexConversationService,
    private readonly print: CodexPrintService,
    private readonly homes: CodexHomeService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.port.discardLeftovers();
    } catch (error) {
      this.logger.warn("the files left by earlier Codex steps stay", { error });
    }
  }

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
      description: CODEX_AGENT,
      find: () => this.installation.find(),
      models: { list: ({ fresh }) => this.models(fresh) },
      sessions: {
        prepare: (choice) => this.ready(choice),
        status: this.status,
        conversation: this.conversation,
        resumes: true,
        locksFolder: true,
        commandDoor: "mailbox",
        skills: {
          sign: "$",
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
        command: "codex login",
        state: () => this.installation.signInState(),
      },
      print: this.print,
      cost: {
        tokens: this.tokens,
        prices: CODEX_PRICES,
      },
    };
  }

  private present<Found>(found: Found | null): Found {
    if (found === null) {
      throw new CodexMissingException("no codex on the PATH", {
        metadata: { agent: CODEX_AGENT.label },
      });
    }
    return found;
  }

  private async models(fresh: boolean): Promise<AgentModelList> {
    const listed = await this.installation.list(fresh);
    if (fresh) {
      void this.readAhead();
    }
    return listed;
  }

  private async ready(choice: AgentChoice): Promise<ReadyAgent> {
    const { path, version } = this.present(await this.installation.find());
    const listed = await this.inTime(this.installation.modelsOf(path));
    const effort = this.effortOf(listed, choice);
    return {
      version,
      effort,
      launch: (start) =>
        this.launch(path, { start, effort, listed, fastMode: choice.fastMode }),
    };
  }

  private effortOf(
    listed: readonly CodexListedModel[] | null,
    { model, effort }: AgentChoice,
  ): AgentEffort | null {
    if (model === AGENT_DEFAULT_MODEL) {
      return null;
    }
    if (listed === null) {
      return effort;
    }
    const row = listed.find(({ slug }) => slug === model) ?? null;
    if (row === null) {
      throw new CodexModelNotListedException(
        "the list Codex gave does not hold this model",
        { metadata: { agent: CODEX_AGENT.label, model } },
      );
    }
    return effortUsedOf(effort, this.installation.modelOf(row));
  }

  private async launch(
    command: string,
    { start, effort, listed, fastMode }: PreparedLaunch,
  ): Promise<AgentSessionLaunch> {
    const variable = start.hooks?.commandVariable ?? null;
    const waitMs = start.playsStepPrompt ? STEP_ANSWER_WAIT_MS : ANSWER_WAIT_MS;
    const [trusted, own] = await Promise.all([
      variable === null
        ? null
        : this.inTime(this.trusted(command, variable), waitMs),
      this.inTime(this.installation.settingsOf(command), waitMs),
    ]);
    if (trusted === null) {
      this.logger.warn("a Codex session starts without its hooks");
    }
    if (own === null && start.playsStepPrompt) {
      throw new AgentCannotPlayStepException(SETTINGS_UNREAD);
    }
    if (own === null) {
      this.logger.warn(
        "a Codex session starts with its settings unread: without the Verdikt instruction, and maybe without the verdikt command",
      );
    }
    const tier = this.speeds.tierOf({
      model: this.namedModel(start.model),
      fastMode,
      own,
      listed,
    });
    return {
      command,
      args: this.launches.argumentsOf(start, {
        effort,
        trusted,
        tier,
        ownSandbox: own,
        ownEnvironment: own?.shellEnvironment ?? null,
        instruction:
          own === null
            ? null
            : this.launches.instructionOf(start, {
                own: own.instructions,
                speed: tier === null ? null : { tier, from: this.clock.now() },
              }),
      }),
      env: {},
      tellsStatus: trusted !== null,
    };
  }

  private async refusalIn(
    place: SessionPlace,
    conversation: AgentStartConversation,
  ): Promise<string | null> {
    return (await this.beganAnotherWay(place, conversation))
      ? BEGAN_ANOTHER_WAY
      : this.refusalOf(place);
  }

  private async beganAnotherWay(
    { accountEnv }: SessionPlace,
    conversation: AgentStartConversation,
  ): Promise<boolean> {
    const from =
      conversation.kind === "fork" ? conversation.from : conversation.id;
    return conversation.kind !== "new" && from !== null
      ? this.port.ranWithNobodyThere(
          from,
          this.conversation.foldersOf(accountEnv),
        )
      : false;
  }

  private async refusalOf({ folder }: SessionPlace): Promise<string | null> {
    const path = await this.installation.locate();
    if (path === null) {
      return null;
    }
    const own = await this.inTime(
      this.installation.settingsOf(path),
      STEP_ANSWER_WAIT_MS,
    );
    if (own === null) {
      return SETTINGS_UNREAD;
    }
    const { folders, mainFolder } = await this.port.foldersTrustedAs(folder);
    return folders.some((one) => own.foldersKnown.includes(one))
      ? null
      : `Once, in a terminal, run cd "${mainFolder}" && codex, answer its question, close Codex, then retry the step. Codex asks whether you trust this folder before it starts, so this step did not start.`;
  }

  private namedModel(model: string): string | null {
    return model === AGENT_DEFAULT_MODEL ? null : model;
  }

  private async readAhead(): Promise<void> {
    try {
      const path = await this.installation.locate();
      if (path !== null) {
        await this.trusted(path, AGENT_COMMAND_VARIABLE);
      }
    } catch (error) {
      this.logger.warn("what a Codex session needs could not be read ahead", {
        error,
      });
    }
  }

  private async trusted(
    path: string,
    variable: string,
  ): Promise<TrustedHooks | null> {
    const hooks = this.launches.hooksOf(variable);
    const trust = await this.installation.trustOf(path, hooks);
    return trust === null ? null : { hooks, trust };
  }

  private async inTime<Read>(
    reading: Promise<Read | null>,
    waitMs = ANSWER_WAIT_MS,
  ): Promise<Read | null> {
    const late = Promise.withResolvers<null>();
    const timer = setTimeout(late.resolve, waitMs, null);
    try {
      return await Promise.race([reading, late.promise]);
    } catch (error) {
      this.logger.warn("a question to Codex failed", { error });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
