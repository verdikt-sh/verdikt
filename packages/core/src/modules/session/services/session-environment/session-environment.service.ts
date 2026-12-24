import { Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { WorkflowScriptCopy } from "@repo/core/modules/session/domain/session/session.types";
import { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import type { FrozenSkillsPlugin } from "@repo/core/modules/skill/skill.service";

export interface SessionToolGrant {
  config: string | null;
  env: Record<string, string>;
  workflowScript: WorkflowScriptCopy | null;
  skills: FrozenSkillsPlugin | null;
}

export interface SessionLaunchTools extends Omit<
  SessionToolGrant,
  "workflowScript"
> {
  workflowScript: string | null;
}

export interface SessionTools {
  open(sessionId: string): Promise<SessionToolGrant | null>;
  close(sessionId: string): Promise<void>;
}

const NO_TOOLS: SessionTools = {
  open: () => Promise.resolve(null),
  close: () => Promise.resolve(),
};

@Injectable()
export class SessionEnvironmentService {
  private readonly given = new Map<string, readonly string[]>();
  private tools: SessionTools = NO_TOOLS;

  public constructor(
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly logging: LoggingService,
    private readonly workflowRuns: SessionWorkflowRunService,
  ) {}

  public toolsWith(tools: SessionTools): void {
    this.tools = tools;
  }

  public async toolsOf(sessionId: string): Promise<SessionLaunchTools | null> {
    const grant = await this.tools.open(sessionId);
    if (grant === null) {
      return null;
    }
    const { workflowScript: script, ...tools } = grant;
    return {
      ...tools,
      workflowScript:
        script === null
          ? null
          : await this.workflowRuns.scriptOpened(sessionId, script),
    };
  }

  public give(
    sessionId: string,
    env: Record<string, string>,
  ): Record<string, string> {
    this.given.set(sessionId, Object.keys(env));
    return env;
  }

  public forget(sessionId: string): void {
    this.given.delete(sessionId);
    void this.workflowRuns.scriptClosed(sessionId);
    void this.tools.close(sessionId).catch((error: unknown) => {
      this.logging.warn("the tools of a session could not be closed", {
        context: "session",
        sessionId,
        error: error instanceof Error ? error.name : "unknown",
      });
    });
  }

  public namesOf(sessionId: string): string[] {
    const shell = Object.keys(this.shellEnvironment.agentEnvironment({}));
    return [...new Set([...shell, ...(this.given.get(sessionId) ?? [])])];
  }
}
