import { Injectable } from "@nestjs/common";
import type {
  AgentEffort,
  AgentStart,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AGENT_DEFAULT_MODEL,
  promptWithStepInstructionOf,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  hookArgumentsOf,
  tierArgumentsOf,
  trustArgumentsOf,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.mapper";
import type {
  CodexHook,
  CodexHookTrust,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  CODEX_HOOK_EVENTS,
  CODEX_HOOK_MATCHERS,
} from "@repo/core/modules/codex/domain/codex-agent/codex-hook.catalog";
import { mcpArgumentsOf } from "@repo/core/modules/codex/domain/codex-agent/codex-mcp.catalog";
import type { CodexOwnSandbox } from "@repo/core/modules/codex/domain/codex-agent/codex-sandbox.types";
import type { CodexShellEnvironment } from "@repo/core/modules/codex/domain/codex-agent/codex-shell-environment.types";
import {
  type CodexSpeedMark,
  speedMarkOf,
} from "@repo/core/modules/codex/domain/codex-speed/codex-speed.catalog";
import { CodexSandboxDomainService } from "@repo/core/modules/codex/domain/services/codex-sandbox/codex-sandbox.domain-service";
import { CodexShellEnvironmentDomainService } from "@repo/core/modules/codex/domain/services/codex-shell-environment/codex-shell-environment.domain-service";

export interface CodexLaunchOptions {
  effort: AgentEffort | null;
  trusted: TrustedHooks | null;
  tier: string | null;
  instruction: string | null;
  ownSandbox: CodexOwnSandbox | null;
  ownEnvironment: CodexShellEnvironment | null;
}

export interface TrustedHooks {
  hooks: readonly CodexHook[];
  trust: readonly CodexHookTrust[];
}

const HOOK_TIMEOUT_SECONDS = 2;

@Injectable()
export class CodexLaunchService {
  public constructor(
    private readonly sandboxes: CodexSandboxDomainService,
    private readonly environments: CodexShellEnvironmentDomainService,
  ) {}

  public hooksOf(commandVariable: string): CodexHook[] {
    return [...CODEX_HOOK_EVENTS.keys()].map((event) => ({
      event,
      matcher: CODEX_HOOK_MATCHERS.get(event) ?? null,
      command: `"$${commandVariable}" hook ${event}`,
      timeoutSeconds: HOOK_TIMEOUT_SECONDS,
    }));
  }

  private hookSettingsOf(trusted: TrustedHooks | null): string[] {
    return trusted === null
      ? []
      : [...hookArgumentsOf(trusted.hooks), ...trustArgumentsOf(trusted.trust)];
  }

  public instructionOf(
    { instruction, conversation, prompt }: AgentStart,
    { own, speed }: { own: string | null; speed: CodexSpeedMark | null },
  ): string {
    const turnsAtOnce = conversation.kind === "new" && prompt !== null;
    return [
      ...(own === null || own.trim() === "" ? [] : [own]),
      instruction,
      ...(speed === null || !turnsAtOnce ? [] : [speedMarkOf(speed)]),
    ].join("\n\n");
  }

  public argumentsOf(
    start: AgentStart,
    {
      effort,
      trusted,
      tier,
      instruction,
      ownSandbox,
      ownEnvironment,
    }: CodexLaunchOptions,
  ): string[] {
    const options = [
      ...this.sandboxes.argumentsOf({
        ...start,
        isFork: start.conversation.kind === "fork",
        own: ownSandbox,
      }),
      ...this.environments.argumentsOf(start.mailboxCommand, ownEnvironment),
      ...(start.model === AGENT_DEFAULT_MODEL ? [] : ["-m", start.model]),
      ...(effort === null
        ? []
        : ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`]),
      ...(tier === null ? [] : tierArgumentsOf(tier)),
      ...(instruction === null
        ? []
        : ["-c", `developer_instructions=${JSON.stringify(instruction)}`]),
      ...this.hookSettingsOf(trusted),
      ...mcpArgumentsOf(start.mcpConfig),
    ];
    const { conversation } = start;
    const given =
      conversation.kind === "new"
        ? start.prompt
        : promptWithStepInstructionOf(start);
    const prompt = given === null ? [] : [given];
    if (conversation.kind === "new") {
      return [...options, ...(prompt.length === 0 ? [] : ["--", ...prompt])];
    }
    if (conversation.kind === "fork") {
      return ["fork", ...options, "--", conversation.from, ...prompt];
    }
    return conversation.id === null
      ? ["resume", ...options]
      : ["resume", ...options, "--", conversation.id, ...prompt];
  }
}
