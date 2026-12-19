export const MCP_DISK_PORT = Symbol("MCP_DISK_PORT");

export const MCP_FILE_MAX_BYTES = 256 * 1024;

export interface McpFileAt {
  root: string;
  path: string;
}

export interface McpDiskPort {
  read(file: McpFileAt): Promise<string | null>;
}
