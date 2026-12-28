import { Injectable } from "@nestjs/common";
import type {
  AgentChoice,
  AgentInstallation,
  AgentModelList,
  AgentPrintRequest,
  AgentProviderPort,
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
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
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
    private readonly launches: ClaudeLaunchService,
    private readonly status: ClaudeReportService,
    private readonly conversation: ClaudeConversationService,
  ) {}

  public agentOf(claude: ClaudeProgram): AgentProviderPort {
    return {
      description: CLAUDE_AGENT,
      find: () => this.found(claude),
      models: { list: (options) => this.listed(claude, options) },
      sessions: {
        prepare: (choice) => this.ready(claude, choice),
        status: this.status,
        conversation: this.conversation,
        resumes: true,
        locksFolder: true,
        listsSkills: true,
        hasAccounts: true,
      },
      unattended: null,
      signIn: null,
      print: ({ size, ...request }) =>
        claude.print({ ...request, model: PRINT_MODELS[size] }),
    };
  }

  private async found(
    claude: ClaudeProgram,
  ): Promise<AgentInstallation | null> {
    const installation = await claude.find();
    return installation === null ? null : { ...installation, answers: true };
  }

  private async listed(
    claude: ClaudeProgram,
    options: { fresh: boolean },
  ): Promise<AgentModelList> {
    const { models, source, hooksOff } = await claude.models(options);
    return { models, complete: source === "claude-code", hooksOff };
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
        }),
    };
  }
}
