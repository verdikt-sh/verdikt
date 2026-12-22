export const MCP_REDIRECT_PORT = Symbol("MCP_REDIRECT_PORT");

export const MCP_SIGN_IN_DEADLINE_MS = 5 * 60 * 1000;

export interface McpCallback {
  code: string;
  issuer: string | null;
}

export interface McpRedirect {
  url: string;
  callback: Promise<McpCallback | null>;
  close(): void;
}

export interface McpRedirectPort {
  open(state: string): Promise<McpRedirect>;
}
