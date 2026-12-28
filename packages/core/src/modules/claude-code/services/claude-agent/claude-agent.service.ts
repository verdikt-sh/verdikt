import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentChoice,
  AgentPrintRequest,
  AgentProviderPort,
  AgentTokenSource,
  ReadyAgent,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type {
  AcceptedOptions,
  ClaudeChoice,
  ClaudeCodeInstallation,
  MergedModels,
  PrintRequest,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  CLAUDE_HAIKU,
  CLAUDE_SONNET,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-models.constants";
import { CLAUDE_TOKEN_SOURCE } from "@repo/core/modules/claude-code/adapters/token-source/claude-token-source.port";
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
import { CLAUDE_PRICES } from "@repo/core/modules/claude-code/domain/claude-price/claude-price.catalog";
import { ClaudeConversationService } from "@repo/core/modules/claude-code/services/claude-conversation/claude-conversation.service";
import { ClaudeLaunchService } from "@repo/core/modules/claude-code/services/claude-launch/claude-launch.service";
import { ClaudeReportService } from "@repo/core/modules/claude-code/services/claude-report/claude-report.service";

export interface ClaudeProgram {
  find(): Promise<ClaudeCodeInstallation | null>;
  models(options: { fresh: boolean }): Promise<MergedModels>;
  accepted(choice: ClaudeChoice): Promise<AcceptedOptions>;
  print(request: PrintRequest): Promise<string | null>;
}

const PRINT_MODELS: Readonly<Record<AgentPrintRequest["size"], string>> = {
  small: CLAUDE_HAIKU,
  medium: CLAUDE_SONNET,
};

@Injectable()
export class ClaudeAgentService {
  public constructor(
    @Inject(CLAUDE_TOKEN_SOURCE) private readonly tokens: AgentTokenSource,
    private readonly launches: ClaudeLaunchService,
    private readonly status: ClaudeReportService,
    private readonly conversation: ClaudeConversationService,
  ) {}

  public agentOf(claude: ClaudeProgram): AgentProviderPort {
    return {
      description: CLAUDE_AGENT,
      find: () => claude.find(),
      models: { list: (options) => claude.models(options) },
      sessions: {
        prepare: (choice) => this.ready(claude, choice),
        status: this.status,
        conversation: this.conversation,
        resumes: true,
        locksFolder: true,
        commandDoor: "loopback",
        listsSkills: true,
      },
      unattended: null,
      signIn: null,
      print: {
        answer: ({ size, ...request }) =>
          claude.print({ ...request, model: PRINT_MODELS[size] }),
        writesTitles: true,
      },
      cost: {
        tokens: this.tokens,
        prices: CLAUDE_PRICES,
      },
    };
  }

  private async ready(
    claude: ClaudeProgram,
    choice: AgentChoice,
  ): Promise<ReadyAgent> {
    const accepted = await claude.accepted(choice);
    return {
      version: accepted.version,
      effort: accepted.effort,
      launch: (start) =>
        Promise.resolve({
          command: accepted.command,
          args: this.launches.argumentsOf(start, accepted),
          env: {},
          tellsStatus: start.hooks !== null,
        }),
    };
  }
}
