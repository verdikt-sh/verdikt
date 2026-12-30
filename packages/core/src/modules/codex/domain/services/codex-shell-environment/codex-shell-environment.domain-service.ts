import { Injectable } from "@nestjs/common";
import type { AgentMailboxCommand } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type { CodexShellEnvironment } from "@repo/core/modules/codex/domain/codex-agent/codex-shell-environment.types";

const PATH = "PATH";

function optionOf(name: string, value: string | readonly string[]): string[] {
  return ["-c", `shell_environment_policy.${name}=${JSON.stringify(value)}`];
}

@Injectable()
export class CodexShellEnvironmentDomainService {
  public argumentsOf(
    command: AgentMailboxCommand | null,
    own: CodexShellEnvironment | null,
  ): string[] {
    if (command === null || own === null || !own.narrows) {
      return [];
    }
    const { folder, env } = command;
    const given = {
      ...env,
      ...(own.path === null ? {} : { [PATH]: `${folder}:${own.path}` }),
    };
    return [
      ...Object.entries(given).flatMap(([name, value]) =>
        optionOf(`set.${name}`, value),
      ),
      ...(own.includeOnly.length === 0
        ? []
        : optionOf("include_only", [
            ...new Set([...own.includeOnly, ...Object.keys(given)]),
          ])),
    ];
  }
}
