export const MCP_SERVER_NAME = /^[\w-]{1,64}$/u;

export const MCP_SERVER_NAME_PROBLEM =
  "an MCP server name holds only letters, digits, - and _, at most 64";

export const MCP_SERVER_ORIGINS = [
  "project",
  "personal",
  "organisation",
] as const;

export type McpServerOrigin = (typeof MCP_SERVER_ORIGINS)[number];

export interface McpSource {
  origin: McpServerOrigin;
  root: string;
  file: string;
}

export interface LocalMcpServer {
  kind: "local";
  name: string;
  origin: McpServerOrigin;
  root: string;
  file: string;
  command: string;
  args: string[];
  secrets: string[];
}

export interface RemoteMcpServer {
  kind: "remote";
  name: string;
  origin: McpServerOrigin;
  url: string;
}

export type McpServer = LocalMcpServer | RemoteMcpServer;

export type McpCode =
  | { kind: "file"; content: string }
  | {
      kind: "hidden";
      why: "link" | "too-big" | "not-text";
      target: string | null;
      sha256: string | null;
    }
  | { kind: "missing" | "other" | "unreadable" };

export interface McpDeclarations {
  servers: McpServer[];
  problem: string | null;
}
