import { join } from "node:path";

import { AGENT_COMMAND_SCRIPT } from "@repo/core/modules/session/adapters/agent-plugin/agent-command-script.template";
import { agentCommandOf } from "@repo/core/modules/session/adapters/agent-plugin/agent-command.template";

export const AGENT_PLUGIN_NAME = "verdikt";

export const AGENT_PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

export const AGENT_COMMAND_PATH = "bin/verdikt";

export const AGENT_COMMAND_SCRIPT_PATH = "lib/verdikt.cjs";

export const FAKE_AGENT_PLUGIN_FOLDER = "/verdikt/agent-plugin";

export const AGENT_PLUGIN_FOLDER_MODE = 0o700;

export interface AgentPluginFile {
  path: string;
  content: string;
  mode: number;
}

export interface AgentPluginPlace {
  folder: string;
  executable: string;
}

export function agentPluginFilesOf({
  folder,
  executable,
}: AgentPluginPlace): AgentPluginFile[] {
  return [
    {
      path: AGENT_PLUGIN_MANIFEST,
      content: `${JSON.stringify(
        {
          name: AGENT_PLUGIN_NAME,
          description:
            "The verdikt command, for an agent that runs in a Verdikt session.",
        },
        null,
        2,
      )}\n`,
      mode: 0o600,
    },
    {
      path: AGENT_COMMAND_PATH,
      content: agentCommandOf({
        executable,
        script: join(folder, AGENT_COMMAND_SCRIPT_PATH),
      }),
      mode: 0o755,
    },
    {
      path: AGENT_COMMAND_SCRIPT_PATH,
      content: AGENT_COMMAND_SCRIPT,
      mode: 0o644,
    },
  ];
}
