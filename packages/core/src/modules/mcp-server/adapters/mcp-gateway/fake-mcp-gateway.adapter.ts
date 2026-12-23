import type {
  McpAdmission,
  McpAdmissionInput,
  McpGatewayPort,
  McpRoute,
} from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";

export const FAKE_MCP_GATEWAY_URL = "http://127.0.0.1:1";

export class FakeMcpGatewayAdapter implements McpGatewayPort {
  private readonly admitted = new Map<string, ReadonlyMap<string, McpRoute>>();
  private admissions = 0;

  public admit({ routes }: McpAdmissionInput): Promise<McpAdmission> {
    this.admissions += 1;
    const token = `fake-step-token-${String(this.admissions)}`;
    this.admitted.set(token, routes);
    return Promise.resolve({
      url: FAKE_MCP_GATEWAY_URL,
      token,
      revoke: () => {
        this.admitted.delete(token);
        return Promise.resolve();
      },
    });
  }

  public routeOf(token: string, name: string): McpRoute | null {
    return this.admitted.get(token)?.get(name) ?? null;
  }
}
