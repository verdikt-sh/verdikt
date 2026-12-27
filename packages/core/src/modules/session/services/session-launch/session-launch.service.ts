import { Injectable } from "@nestjs/common";
import {
  type AcceptedOptions,
  signInSettingsOf,
} from "@repo/core/modules/claude-code/claude-code.service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import type { TaskLock } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";

export interface SessionLaunchInput {
  accepted: AcceptedOptions;
  accountEnv: Readonly<Record<string, string>>;
  lock: TaskLock;
}

export interface SessionLaunch {
  args: string[];
  env: Record<string, string>;
}

function firstFailureOf(settled: PromiseSettledResult<unknown>[]): unknown {
  for (const result of settled) {
    if (result.status === "rejected") {
      const reason: unknown = result.reason;
      return reason;
    }
  }
  return null;
}

@Injectable()
export class SessionLaunchService {
  public constructor(
    private readonly sessionStart: SessionStartDomainService,
    private readonly hooks: SessionHooksService,
    private readonly plugins: SessionPluginsService,
    private readonly environments: SessionEnvironmentService,
  ) {}

  public async commandEnvOf(
    session: SessionAggregate,
  ): Promise<Record<string, string>> {
    const [hooks, command] = await Promise.all([
      this.hooks.open(session.id, {
        taskId: session.taskId,
        stepIndex: session.stepIndex,
        playsStepPrompt: false,
        model: session.model,
        effort: session.effort,
        claudeCodeVersion: null,
      }),
      this.plugins.commandEnv(),
    ]);
    return { ...command, ...hooks?.env };
  }

  public async launchOf(
    session: SessionAggregate,
    { accepted, accountEnv, lock }: SessionLaunchInput,
  ): Promise<SessionLaunch> {
    const sessionId = session.id;
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    const [hooksOpened, pluginsRead, toolsOpened] = await Promise.allSettled([
      this.hooks.open(sessionId, {
        taskId: session.taskId,
        stepIndex: session.stepIndex,
        playsStepPrompt: session.pendingPrompt !== null,
        model: session.model,
        effort: accepted.effort,
        claudeCodeVersion: accepted.version,
      }),
      this.plugins.plugins(),
      this.environments.toolsOf(sessionId),
    ]);
    if (
      hooksOpened.status === "rejected" ||
      pluginsRead.status === "rejected" ||
      toolsOpened.status === "rejected"
    ) {
      this.hooks.close(sessionId);
      this.environments.forget(sessionId);
      throw firstFailureOf([hooksOpened, pluginsRead, toolsOpened]);
    }
    const hooks = hooksOpened.value;
    const plugins = pluginsRead.value;
    const tools = toolsOpened.value;
    return {
      args: this.sessionStart.argumentsOf(session, {
        effort: accepted.effort,
        fastMode: accepted.fastMode,
        hooksUrl: hooks?.url ?? null,
        hookEvents: accepted.hookEvents,
        theme: accepted.theme,
        accountSettings: signInSettingsOf(accountEnv),
        lockedFolder,
        pluginDirs: plugins.folders,
        mcpConfig: tools?.config ?? null,
        workflowScript: tools?.workflowScript ?? null,
        skills: tools?.skills ?? null,
        hasCommand: hooks !== null && plugins.hasCommand,
      }),
      env: this.environments.give(sessionId, {
        ...accountEnv,
        ...plugins.env,
        ...hooks?.env,
        ...tools?.env,
        ...session.stepEnvironment,
      }),
    };
  }
}
