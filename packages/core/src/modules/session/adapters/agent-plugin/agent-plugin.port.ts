export const AGENT_PLUGIN_PORT = Symbol("AGENT_PLUGIN_PORT");

export interface AgentPluginPort {
  ensure(): Promise<string | null>;
}
