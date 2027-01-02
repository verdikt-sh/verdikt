import { join } from "node:path";

import { AGENT_COMMAND_HOOK } from "@repo/core/modules/session/adapters/agent-plugin/agent-command-hook.template";
import { AGENT_COMMAND_SCRIPT } from "@repo/core/modules/session/adapters/agent-plugin/agent-command-script.template";
import {
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
  AGENT_PLUGIN_MANIFEST,
  AGENT_PLUGIN_NAME,
  type AgentPluginFile,
  type AgentPluginPlace,
  REPORT_ISSUE_SKILL_PATH,
  SESSION_COMMAND_PATH,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

export class AgentPluginFilesMapper {
  public filesOf({
    folder,
    executable,
    client,
  }: AgentPluginPlace): AgentPluginFile[] {
    return [
      {
        path: AGENT_PLUGIN_MANIFEST,
        content: `${JSON.stringify(
          {
            name: AGENT_PLUGIN_NAME,
            description:
              "The verdikt command and the skill that reports an issue of Verdikt, for an agent that runs in a Verdikt session.",
          },
          null,
          2,
        )}\n`,
        mode: 0o600,
      },
      {
        path: AGENT_COMMAND_PATH,
        content: this.commandOf([
          AGENT_COMMAND_HOOK,
          this.runOf(executable, join(folder, AGENT_COMMAND_SCRIPT_PATH)),
        ]),
        mode: 0o755,
      },
      ...(client === null
        ? []
        : [
            {
              path: SESSION_COMMAND_PATH,
              content: this.commandOf([this.runOf(executable, client)]),
              mode: 0o755,
            },
          ]),
      {
        path: AGENT_COMMAND_SCRIPT_PATH,
        content: AGENT_COMMAND_SCRIPT,
        mode: 0o644,
      },
      {
        path: REPORT_ISSUE_SKILL_PATH,
        content: REPORT_ISSUE_SKILL,
        mode: 0o644,
      },
    ];
  }

  private commandOf(run: readonly string[]): string {
    return ["#!/bin/sh", ...run, ""].join("\n");
  }

  private runOf(executable: string, script: string): string {
    return `ELECTRON_RUN_AS_NODE=1 exec ${this.shellQuoted(executable)} ${this.shellQuoted(script)} "$@"`;
  }

  private shellQuoted(value: string): string {
    return `'${value.replaceAll("'", `'\\''`)}'`;
  }
}
