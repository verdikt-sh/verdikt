import { Injectable } from "@nestjs/common";
import type {
  AgentEffort,
  AgentPermissionMode,
  AgentStart,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  hookArgumentsOf,
  trustArgumentsOf,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.mapper";
import type {
  CodexHook,
  CodexHookTrust,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { CODEX_HOOK_EVENTS } from "@repo/core/modules/codex/domain/codex-agent/codex-hook.catalog";
import { mcpArgumentsOf } from "@repo/core/modules/codex/domain/codex-agent/codex-mcp.catalog";

export interface CodexLaunchOptions {
  effort: AgentEffort | null;
  trusted: TrustedHooks | null;
  instruction: string | null;
}

export interface TrustedHooks {
  hooks: readonly CodexHook[];
  trust: readonly CodexHookTrust[];
}

const HOOK_TIMEOUT_SECONDS = 2;

const PERMISSION_MODE_FLAGS: Readonly<
  Record<AgentPermissionMode, readonly string[]>
> = {
  own: [],
  ask: ["-s", "read-only", "-a", "on-request"],
  "accept-edits": ["-s", "workspace-write", "-a", "on-request"],
  auto: ["--approve-for-me"],
  "full-access": ["-s", "danger-full-access", "-a", "never"],
};

@Injectable()
export class CodexLaunchService {
  public hooksOf(commandVariable: string): CodexHook[] {
    return [...CODEX_HOOK_EVENTS.keys()].map((event) => ({
      event,
      command: `"$${commandVariable}" hook ${event}`,
      timeoutSeconds: HOOK_TIMEOUT_SECONDS,
    }));
  }

  public hookSettingsOf(trusted: TrustedHooks | null): string[] {
    return trusted === null
      ? []
      : [...hookArgumentsOf(trusted.hooks), ...trustArgumentsOf(trusted.trust)];
  }

  public joinedInstruction(own: string | null, added: string): string {
    return own === null || own.trim() === "" ? added : `${own}\n\n${added}`;
  }

  public argumentsOf(
    start: AgentStart,
    { effort, trusted, instruction }: CodexLaunchOptions,
  ): string[] {
    const options = [
      ...PERMISSION_MODE_FLAGS[start.permissionMode],
      ...(start.model === AGENT_DEFAULT_MODEL ? [] : ["-m", start.model]),
      ...(effort === null
        ? []
        : ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`]),
      ...(instruction === null
        ? []
        : ["-c", `developer_instructions=${JSON.stringify(instruction)}`]),
      ...this.hookSettingsOf(trusted),
      ...mcpArgumentsOf(start.mcpConfig),
    ];
    const prompt = start.prompt === null ? [] : [start.prompt];
    const { conversation } = start;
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
