import { homedir } from "node:os";
import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const USUAL_HOME = ".grok";

@Injectable()
export class GrokHomeService {
  public constructor(
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public path(accountEnv: Readonly<Record<string, string>> = {}): string {
    const env = this.shellEnvironment.agentEnvironment(accountEnv);
    const chosen = env.GROK_HOME ?? "";
    return chosen === "" ? join(env.HOME ?? homedir(), USUAL_HOME) : chosen;
  }
}
