import { Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface SessionToolGrant {
  config: string | null;
  env: Record<string, string>;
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
  ) {}

  public toolsWith(tools: SessionTools): void {
    this.tools = tools;
  }

  public toolsOf(sessionId: string): Promise<SessionToolGrant | null> {
    return this.tools.open(sessionId);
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
