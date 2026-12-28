import { REPORT_ISSUE_SKILL_NAME } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

export const AGENT_PLUGIN_NAME = "verdikt";

export const AGENT_PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

export const AGENT_COMMAND_PATH = "lib/verdikt";

export const SESSION_COMMAND_FOLDER = "bin";

export const SESSION_COMMAND_PATH = `${SESSION_COMMAND_FOLDER}/verdikt`;

export const AGENT_COMMAND_SCRIPT_PATH = "lib/verdikt.cjs";

export const REPORT_ISSUE_SKILL_PATH = `skills/${REPORT_ISSUE_SKILL_NAME}/SKILL.md`;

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
  client: string | null;
}
