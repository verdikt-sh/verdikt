export const AGENT_PLUGIN_PORT = Symbol("AGENT_PLUGIN_PORT");

export interface WrittenAgentPlugin {
  folder: string;
  command: string;
}

export interface AgentPluginPort {
  ensure(): Promise<WrittenAgentPlugin | null>;
}
