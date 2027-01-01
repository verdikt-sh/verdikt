import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentChoice,
  AgentPrintRequest,
  AgentProviderPort,
  AgentTokenSource,
  ReadyAgent,
  SkillFolderOptions,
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
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface ClaudeProgram {
  find(): Promise<ClaudeCodeInstallation | null>;
  models(options: { fresh: boolean }): Promise<MergedModels>;
  accepted(choice: ClaudeChoice): Promise<AcceptedOptions>;
  print(request: PrintRequest): Promise<string | null>;
}

const PERSONAL_SKILLS_FOLDER = "skills";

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
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public agentOf(claude: ClaudeProgram): AgentProviderPort {
    return {
      description: CLAUDE_AGENT,
      find: () => this.found(claude),
      models: { list: (options) => claude.models(options) },
      sessions: {
        prepare: (choice) => this.ready(claude, choice),
        status: this.status,
        conversation: this.conversation,
        resumes: true,
        locksFolder: true,
        commandDoor: "loopback",
        skills: {
          sign: "/",
          source: {
            from: "folders",
            project: CLAUDE_AGENT.skillsFolder,
            personal: (home, options) => this.personalSkillsOf(home, options),
          },
        },
        steps: { locksFolder: true, refusalIn: () => Promise.resolve(null) },
      },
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

  private async found(
    claude: ClaudeProgram,
  ): Promise<ClaudeCodeInstallation | null> {
    const reading = this.shellEnvironment.state().status === "reading";
    const found = await claude.find();
    if (found !== null || !reading) {
      return found;
    }
    await this.shellEnvironment.whenUsable();
    return claude.find();
  }

  private async personalSkillsOf(
    home: string,
    { early = false }: SkillFolderOptions = {},
  ): Promise<string> {
    if (!early || this.shellEnvironment.earlyEnvironment() === null) {
      await this.shellEnvironment.whenUsable();
    }
    const { folder } = this.shellEnvironment.claudeCodeFolder(home);
    return join(folder, PERSONAL_SKILLS_FOLDER);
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
