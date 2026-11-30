import { Injectable } from "@nestjs/common";
import { AGENT_INSTRUCTION } from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  HOOK_EVENTS,
  HOOK_TOKEN_VARIABLE,
  type SessionEffort,
  type SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";

export interface StartOptions {
  effort: SessionEffort | null;
  fastMode: boolean;
  hooksUrl: string | null;
  theme: string | null;
  lockedFolder: string | null;
}

const LOCKED_TOOLS = ["Edit", "Write", "NotebookEdit"] as const;

const PERMISSION_MODE_FLAGS: Readonly<
  Record<SessionPermissionMode, string | null>
> = {
  own: null,
  ask: "default",
  "accept-edits": "acceptEdits",
  auto: "auto",
  "full-access": "bypassPermissions",
};

const HOOK_TIMEOUT_SECONDS = 2;

@Injectable()
export class SessionStartDomainService {
  public argumentsOf(
    session: SessionAggregate,
    options: StartOptions,
  ): string[] {
    const shared = [
      ...this.permissionOf(session.permissionMode),
      "--model",
      session.model,
      ...(options.effort === null ? [] : ["--effort", options.effort]),
      ...this.settingsOf(options),
      "--append-system-prompt",
      AGENT_INSTRUCTION,
    ];
    return session.started
      ? ["--resume", session.conversationId, ...shared]
      : [
          "--session-id",
          session.conversationId,
          ...shared,
          "--",
          session.prompt,
        ];
  }

  private settingsOf({
    fastMode,
    hooksUrl,
    theme,
    lockedFolder,
  }: StartOptions): string[] {
    if (
      !fastMode &&
      hooksUrl === null &&
      theme === null &&
      lockedFolder === null
    ) {
      return [];
    }
    const settings = {
      ...(fastMode ? { fastMode: true } : {}),
      ...(theme === null ? {} : { theme }),
      ...(hooksUrl === null ? {} : { hooks: this.hooksOf(hooksUrl) }),
      ...(lockedFolder === null ? {} : this.lockOf(lockedFolder)),
    };
    return ["--settings", JSON.stringify(settings)];
  }

  private lockOf(folder: string): Record<string, unknown> {
    return {
      permissions: {
        deny: LOCKED_TOOLS.map((tool) => `${tool}(/${folder}/**)`),
      },
      sandbox: {
        enabled: true,
        allowUnsandboxedCommands: false,
        failIfUnavailable: true,
        filesystem: { denyWrite: [folder] },
      },
    };
  }

  private hooksOf(hooksUrl: string): Record<string, unknown[]> {
    return Object.fromEntries(
      HOOK_EVENTS.map((event) => [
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
