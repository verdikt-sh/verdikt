import type { AgentMailboxCommand } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type { CodexShellEnvironment } from "@repo/core/modules/codex/domain/codex-agent/codex-shell-environment.types";
import { CodexShellEnvironmentDomainService } from "@repo/core/modules/codex/domain/services/codex-shell-environment/codex-shell-environment.domain-service";
import { describe, expect, it } from "vitest";

const COMMAND: AgentMailboxCommand = {
  folder: "/plugin/bin",
  env: { VERDIKT_COMMAND: "/plugin/verdikt", PATH: "/plugin/bin:/usr/bin" },
};

const NARROW: CodexShellEnvironment = {
  narrows: true,
  path: null,
  includeOnly: [],
};

const NAMED = [
  "-c",
  'shell_environment_policy.set.VERDIKT_COMMAND="/plugin/verdikt"',
];

describe("CodexShellEnvironmentDomainService", () => {
  const environments = new CodexShellEnvironmentDomainService();

  it("leaves the settings alone when they let every variable through, when nobody knows them, or without a command to keep", () => {
    expect(
      environments.argumentsOf(COMMAND, { ...NARROW, narrows: false }),
    ).toEqual([]);
    expect(environments.argumentsOf(COMMAND, null)).toEqual([]);
    expect(environments.argumentsOf(null, NARROW)).toEqual([]);
  });

  it("gives the variables of the command back to a shell the user's settings cut off from them", () => {
    expect(environments.argumentsOf(COMMAND, NARROW)).toEqual([
      ...NAMED,
      "-c",
      'shell_environment_policy.set.PATH="/plugin/bin:/usr/bin"',
    ]);
  });

  it("puts the command before the PATH the user chose for the shells of Codex", () => {
    expect(
      environments.argumentsOf(COMMAND, { ...NARROW, path: "/opt/mine" }),
    ).toEqual([
      ...NAMED,
      "-c",
      'shell_environment_policy.set.PATH="/plugin/bin:/opt/mine"',
    ]);
  });

  it("adds the variables to the only ones the user keeps, each once", () => {
    expect(
      environments.argumentsOf(COMMAND, {
        ...NARROW,
        includeOnly: ["PATH", "HOME"],
      }),
    ).toContain(
      'shell_environment_policy.include_only=["PATH","HOME","VERDIKT_COMMAND"]',
    );
  });
});
