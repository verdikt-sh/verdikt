import { homedir } from "node:os";
import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const USUAL_HOME = ".codex";

@Injectable()
export class CodexHomeService {
  public constructor(
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public path(): string {
    const env = this.shellEnvironment.agentEnvironment({});
    const chosen = env.CODEX_HOME ?? "";
    return chosen === "" ? join(env.HOME ?? homedir(), USUAL_HOME) : chosen;
  }
}
