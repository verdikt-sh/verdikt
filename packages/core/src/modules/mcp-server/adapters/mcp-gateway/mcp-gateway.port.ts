export const MCP_GATEWAY_PORT = Symbol("MCP_GATEWAY_PORT");

export const MCP_GATEWAY_PATH = "/mcp/";

export type McpExchange = (message: string) => Promise<string | null>;

export type McpBearer = () => Promise<string | null>;

export type McpRoute =
  | { kind: "local"; exchange: McpExchange }
  | { kind: "remote"; url: string; bearer: McpBearer };

export interface McpAdmissionInput {
  runId: string;
  sessionId: string;
  routes: ReadonlyMap<string, McpRoute>;
}

export interface McpAdmission {
  url: string;
  token: string;
  revoke: () => Promise<void>;
}

export interface McpGatewayPort {
  admit(input: McpAdmissionInput): Promise<McpAdmission>;
}
