export const AGENT_PLUGIN_NAME = "verdikt";

export const AGENT_PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

export const AGENT_COMMAND_PATH = "lib/verdikt";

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
