import type { McpCode } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export const MCP_DISK_PORT = Symbol("MCP_DISK_PORT");

export const MCP_FILE_MAX_BYTES = 256 * 1024;

export interface McpFileAt {
  root: string;
  path: string;
}

export interface McpDiskPort {
  home(): string;
  read(file: McpFileAt): Promise<string | null>;
  code(file: McpFileAt): Promise<McpCode>;
}
