import { Injectable } from "@nestjs/common";
import type {
  AgentHooks,
  AgentPermissionMode,
  AgentStart,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { AcceptedOptions } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import { signInSettingsOf } from "@repo/core/modules/claude-code/domain/outside-sign-in/outside-sign-in.catalog";

export type AcceptedLaunch = Pick<
  AcceptedOptions,
  "effort" | "fastMode" | "theme" | "hookEvents"
>;

const HOOK_EVENTS = [
  "UserPromptSubmit",
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "PostToolUseFailure",
  "Notification",
  "Elicitation",
  "Stop",
  "StopFailure",
  "SessionEnd",
  "SubagentStop",
] as const;

const PERMISSION_MODE_FLAGS: Readonly<
  Record<AgentPermissionMode, string | null>
> = {
  own: null,
  ask: "default",
  "accept-edits": "acceptEdits",
  auto: "auto",
  "full-access": "bypassPermissions",
};

const COMMAND_RULES = ["verdikt", "verdikt *"] as const;

const HOOK_TIMEOUT_SECONDS = 2;

@Injectable()
export class ClaudeLaunchService {
  public argumentsOf(start: AgentStart, options: AcceptedLaunch): string[] {
    return [
      ...this.conversationOf(start),
      ...this.permissionOf(start.permissionMode),
      "--model",
      start.model,
      ...(options.effort === null ? [] : ["--effort", options.effort]),
      ...this.settingsOf(start, options),
      ...[
        ...start.pluginFolders,
        ...(start.skillsFolder === null ? [] : [start.skillsFolder]),
      ].flatMap((dir) => ["--plugin-dir", dir]),
      ...(start.mcpConfig === null ? [] : ["--mcp-config", start.mcpConfig]),
      "--append-system-prompt",
      start.instruction,
      ...(start.isStep ? ["--system-prompt-snapshot", "off"] : []),
      ...(start.prompt === null ? [] : ["--", start.prompt]),
    ];
  }

  private conversationOf({ conversation }: AgentStart): string[] {
    if (conversation.kind === "new") {
      return ["--session-id", conversation.id];
    }
    if (conversation.kind === "resume") {
      return [
        "--resume",
        ...(conversation.id === null ? [] : [conversation.id]),
      ];
    }
    return [
      "--resume",
      conversation.from,
      "--fork-session",
      "--session-id",
      conversation.id,
    ];
  }

  private settingsOf(
    {
      hooks,
      accountEnv,
      lockedFolder,
      workflowScript,
      skillsFolder,
      hasCommand,
    }: AgentStart,
    { fastMode, theme, hookEvents }: AcceptedLaunch,
  ): string[] {
    const accountSettings = signInSettingsOf(accountEnv);
    if (
      !fastMode &&
      hooks === null &&
      theme === null &&
      Object.keys(accountSettings).length === 0 &&
      lockedFolder === null &&
      workflowScript === null &&
      skillsFolder === null &&
      !hasCommand
    ) {
      return [];
    }
    const allow = [
      ...(hasCommand ? COMMAND_RULES.map((rule) => `Bash(${rule})`) : []),
      ...(workflowScript === null
        ? []
        : ["Workflow", `Read(/${workflowScript})`]),
      ...(skillsFolder === null ? [] : [`Read(/${skillsFolder}/**)`]),
    ];
    const lock =
      lockedFolder === null ? null : this.lockOf(lockedFolder, hasCommand);
    const settings = {
      ...(fastMode ? { fastMode: true } : {}),
      ...(theme === null ? {} : { theme }),
      ...accountSettings,
      ...(hooks === null ? {} : { hooks: this.hooksOf(hooks, hookEvents) }),
      ...lock,
      ...(allow.length === 0
        ? {}
        : { permissions: { ...lock?.permissions, allow } }),
    };
    return ["--settings", JSON.stringify(settings)];
  }

  private lockOf(
    folder: string,
    hasCommand: boolean,
  ): {
    permissions: { deny: string[] };
    sandbox: Record<string, unknown>;
  } {
    return {
      permissions: {
        deny: [`Edit(/${folder}/**)`],
      },
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        ...(hasCommand ? { excludedCommands: [...COMMAND_RULES] } : {}),
        failIfUnavailable: true,
        filesystem: { denyWrite: [folder] },
        network: { allowedDomains: ["*"] },
      },
    };
  }

  private hooksOf(
    { url, tokenVariable }: AgentHooks,
    hookEvents: readonly string[],
  ): Record<string, unknown[]> {
    return Object.fromEntries(
      [...HOOK_EVENTS, ...hookEvents].map((event) => [
        event,
        [
          {
            hooks: [
              {
                type: "http",
                url: `${url}/hook/${event}`,
                headers: { Authorization: `Bearer $${tokenVariable}` },
                allowedEnvVars: [tokenVariable],
                timeout: HOOK_TIMEOUT_SECONDS,
              },
            ],
          },
        ],
      ]),
    );
  }

  private permissionOf(mode: AgentPermissionMode): string[] {
    const flag = PERMISSION_MODE_FLAGS[mode];
    return flag === null ? [] : ["--permission-mode", flag];
  }
}
