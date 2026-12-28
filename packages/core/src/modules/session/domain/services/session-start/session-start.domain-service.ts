import { Injectable } from "@nestjs/common";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionLockNotReadyException,
  SessionMemberTaskGoneException,
  SessionTaskPutDownException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  HOOK_EVENTS,
  HOOK_TOKEN_VARIABLE,
  type SessionEffort,
  type SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  frozenSkillCallOf,
  type FrozenSkillsPlugin,
} from "@repo/core/modules/skill/domain/skill/frozen-skill.catalog";

export interface StartOptions {
  effort: SessionEffort | null;
  fastMode: boolean;
  hooksUrl: string | null;
  hookEvents: readonly string[];
  theme: string | null;
  accountSettings: Readonly<Record<string, unknown>>;
  lockedFolder: string | null;
  pluginDirs: readonly string[];
  mcpConfig: string | null;
  workflowScript: string | null;
  skills: FrozenSkillsPlugin | null;
  hasCommand: boolean;
}

const PERMISSION_MODE_FLAGS: Readonly<
  Record<SessionPermissionMode, string | null>
> = {
  own: null,
  ask: "default",
  "accept-edits": "acceptEdits",
  auto: "auto",
  "full-access": "bypassPermissions",
};

const COMMAND_RULES = ["verdikt", "verdikt *"] as const;

const HOOK_TIMEOUT_SECONDS = 2;

const SKILL_CALL = /^\/(?<skill>\S+)/u;

@Injectable()
export class SessionStartDomainService {
  public lockedFolderOf(taskId: string, lock: TaskLock): string | null {
    this.refuseIfRefused(taskId, lock);
    if (lock.kind !== "folder") {
      return null;
    }
    if (lock.folder === null) {
      throw new SessionLockNotReadyException(
        "the task folder of a picked-up task is not known yet",
        { metadata: { taskId } },
      );
    }
    return lock.folder;
  }

  public refuseIfRefused(taskId: string, lock: TaskLock): void {
    if (lock.kind !== "refused") {
      return;
    }
    if (lock.reason === "put-down") {
      throw new SessionTaskPutDownException("the task is put down", {
        metadata: { taskId },
      });
    }
    throw new SessionMemberTaskGoneException(
      `its member's task is ${lock.reason}`,
      { metadata: { taskId } },
    );
  }

  public argumentsOf(
    session: SessionAggregate,
    options: StartOptions,
  ): string[] {
    const instruction = options.hasCommand
      ? COMMANDING_AGENT_INSTRUCTION
      : AGENT_INSTRUCTION;
    const shared = [
      ...this.permissionOf(session.permissionMode),
      "--model",
      session.model,
      ...(options.effort === null ? [] : ["--effort", options.effort]),
      ...this.settingsOf(options),
      ...[
        ...options.pluginDirs,
        ...(options.skills === null ? [] : [options.skills.folder]),
      ].flatMap((dir) => ["--plugin-dir", dir]),
      ...(options.mcpConfig === null
        ? []
        : ["--mcp-config", options.mcpConfig]),
      "--append-system-prompt",
      session.stepInstruction === null
        ? instruction
        : `${instruction}\n\n${session.stepInstruction}`,
      ...(this.isStep(session) ? ["--system-prompt-snapshot", "off"] : []),
    ];
    if (session.started) {
      return session.pendingPrompt === null
        ? ["--resume", session.conversationId, ...shared]
        : [
            "--resume",
            session.conversationId,
            ...shared,
            "--",
            this.calling(session.pendingPrompt, options.skills),
          ];
    }
    return [
      ...this.firstStartOf(session),
      ...shared,
      "--",
      this.calling(session.pendingPrompt ?? session.prompt, options.skills),
    ];
  }

  private calling(prompt: string, plugin: FrozenSkillsPlugin | null): string {
    const called = SKILL_CALL.exec(prompt)?.groups?.skill ?? null;
    return called !== null && plugin?.skills.includes(called) === true
      ? `/${frozenSkillCallOf(called)}${prompt.slice(called.length + 1)}`
      : prompt;
  }

  private firstStartOf(session: SessionAggregate): string[] {
    const resumed = session.resumedConversationId;
    if (resumed === null) {
      return ["--session-id", session.conversationId];
    }
    if (resumed === session.conversationId) {
      return ["--resume", resumed];
    }
    return [
      "--resume",
      resumed,
      "--fork-session",
      "--session-id",
      session.conversationId,
    ];
  }

  private isStep(session: SessionAggregate): boolean {
    return session.pendingPrompt !== null || session.stepInstruction !== null;
  }

  private settingsOf({
    fastMode,
    hooksUrl,
    hookEvents,
    theme,
    accountSettings,
    lockedFolder,
    workflowScript,
    skills,
    hasCommand,
  }: StartOptions): string[] {
    if (
      !fastMode &&
      hooksUrl === null &&
      theme === null &&
      Object.keys(accountSettings).length === 0 &&
      lockedFolder === null &&
      workflowScript === null &&
      skills === null &&
      !hasCommand
    ) {
      return [];
    }
    const allow = [
      ...(hasCommand ? COMMAND_RULES.map((rule) => `Bash(${rule})`) : []),
      ...(workflowScript === null
        ? []
        : ["Workflow", `Read(/${workflowScript})`]),
      ...(skills === null ? [] : [`Read(/${skills.folder}/**)`]),
    ];
    const lock =
      lockedFolder === null ? null : this.lockOf(lockedFolder, hasCommand);
    const settings = {
      ...(fastMode ? { fastMode: true } : {}),
      ...(theme === null ? {} : { theme }),
      ...accountSettings,
      ...(hooksUrl === null
        ? {}
        : { hooks: this.hooksOf(hooksUrl, hookEvents) }),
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
    hooksUrl: string,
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
                url: `${hooksUrl}/hook/${event}`,
                headers: { Authorization: `Bearer $${HOOK_TOKEN_VARIABLE}` },
                allowedEnvVars: [HOOK_TOKEN_VARIABLE],
                timeout: HOOK_TIMEOUT_SECONDS,
              },
            ],
          },
        ],
      ]),
    );
  }

  private permissionOf(mode: SessionPermissionMode): string[] {
    const flag = PERMISSION_MODE_FLAGS[mode];
    return flag === null ? [] : ["--permission-mode", flag];
  }
}
