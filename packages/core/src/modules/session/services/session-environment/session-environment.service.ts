import { Injectable } from "@nestjs/common";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

@Injectable()
export class SessionEnvironmentService {
  private readonly given = new Map<string, readonly string[]>();

  public constructor(
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public give(
    sessionId: string,
    env: Record<string, string>,
  ): Record<string, string> {
    this.given.set(sessionId, Object.keys(env));
    return env;
  }

  public forget(sessionId: string): void {
    this.given.delete(sessionId);
  }

  public namesOf(sessionId: string): string[] {
    const shell = Object.keys(this.shellEnvironment.agentEnvironment({}));
    return [...new Set([...shell, ...(this.given.get(sessionId) ?? [])])];
  }
}
