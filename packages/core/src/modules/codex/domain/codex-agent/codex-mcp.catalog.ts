import { mcpServersIn } from "@repo/core/modules/agent-provider/domain/agent/unattended-run.catalog";

const MCP_SERVER_PREFIX = "verdikt_";

export function mcpArgumentsOf(config: string | null): string[] {
  return config === null
    ? []
    : mcpServersIn(config).flatMap(({ name, url, tokenVariable }) => {
        const settings = [
          `url=${JSON.stringify(url)}`,
          ...(tokenVariable === null
            ? []
            : [`bearer_token_env_var=${JSON.stringify(tokenVariable)}`]),
          `default_tools_approval_mode="approve"`,
        ];
        return [
          "-c",
          `mcp_servers.${MCP_SERVER_PREFIX}${name}={${settings.join(",")}}`,
        ];
      });
}
