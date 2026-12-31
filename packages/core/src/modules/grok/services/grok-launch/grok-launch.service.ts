import { Injectable } from "@nestjs/common";
import type {
  AgentEffort,
  AgentPermissionMode,
  AgentStart,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AGENT_DEFAULT_MODEL,
  promptWithStepInstructionOf,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import type { GrokHook } from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  conversationArgumentsOf,
  LOCKED_SANDBOX,
  pluginArgumentsOf,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import { GROK_HOOK_EVENTS } from "@repo/core/modules/grok/domain/grok-agent/grok-hook.catalog";

export interface GrokLaunchFolders {
  pluginFolder: string | null;
  serversFolder: string | null;
}

export interface GrokModelChoice {
  model: string;
  effort: AgentEffort | null;
}

const HOOK_TIMEOUT_SECONDS = 2;

const SETTINGS_VARIABLE = "GROK_CONFIG";

const AUTO_REVIEW_VARIABLE = "GROK_AUTO_PERMISSION_MODE";

const ASKING = ["--permission-mode", "default"];

const PERMISSION_ARGUMENTS: Readonly<
  Record<AgentPermissionMode, readonly string[]>
> = {
  own: [],
  ask: ASKING,
  "accept-edits": [...ASKING, "--allow", "Edit(./**)"],
  auto: ["--permission-mode", "auto"],
  "full-access": ["--permission-mode", "bypassPermissions"],
};

const COMMAND_RULE = ["--allow", "Bash(verdikt *)"];

const ASKING_MODES: ReadonlySet<AgentPermissionMode> = new Set([
  "ask",
  "accept-edits",
]);

@Injectable()
export class GrokLaunchService {
  public hooksOf(commandVariable: string): GrokHook[] {
    return [...GROK_HOOK_EVENTS.keys()].map((event) => ({
      event,
      command: `"$${commandVariable}" hook ${event}`,
      timeoutSeconds: HOOK_TIMEOUT_SECONDS,
    }));
  }

  public argumentsOf(
    start: AgentStart,
    { pluginFolder, serversFolder }: GrokLaunchFolders,
  ): string[] {
    const { conversation } = start;
    const isLost = conversation.kind === "resume" && conversation.id === null;
    const prompt =
      conversation.kind === "new"
        ? start.prompt
        : promptWithStepInstructionOf(start);
    return [
      ...conversationArgumentsOf(conversation),
      ...PERMISSION_ARGUMENTS[start.permissionMode],
      ...(start.isStep && start.hasCommand ? COMMAND_RULE : []),
      ...(start.lockedFolder === null ? [] : ["--sandbox", LOCKED_SANDBOX]),
      ...pluginArgumentsOf(conversation, pluginFolder),
      ...(serversFolder === null || conversation.kind !== "new"
        ? []
        : ["--add-dir", serversFolder]),
      "--rules",
      start.instruction,
      ...(prompt === null || isLost ? [] : ["--", prompt]),
    ];
  }

  public environmentOf(
    choice: GrokModelChoice,
    permissionMode: AgentPermissionMode,
  ): Record<string, string> {
    return {
      ...this.settingsOf(choice),
      ...(ASKING_MODES.has(permissionMode)
        ? { [AUTO_REVIEW_VARIABLE]: "false" }
        : {}),
    };
  }

  private settingsOf({
    model,
    effort,
  }: GrokModelChoice): Record<string, string> {
    const models = {
      ...(model === AGENT_DEFAULT_MODEL ? {} : { default: model }),
      ...(effort === null ? {} : { default_reasoning_effort: effort }),
    };
    return Object.keys(models).length === 0
      ? {}
      : { [SETTINGS_VARIABLE]: JSON.stringify({ models }) };
  }
}
