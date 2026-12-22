import type { INestApplicationContext } from "@nestjs/common";
import { InMemoryMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/in-memory-mcp-disk.adapter";
import { MCP_DISK_PORT } from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import { FakeMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/fake-mcp-gateway.adapter";
import { MCP_GATEWAY_PORT } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";
import { FakeMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/fake-mcp-redirect.adapter";
import { MCP_REDIRECT_PORT } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";

export interface FakeMcp {
  disk: InMemoryMcpDiskAdapter;
  gateway: FakeMcpGatewayAdapter;
  redirects: FakeMcpRedirectAdapter;
}

interface Wanted<T> {
  token: symbol;
  type: new () => T;
}

function adapterOf<T>(
  app: INestApplicationContext,
  { token, type }: Wanted<T>,
): T {
  const adapter = app.get<symbol, unknown>(token, { strict: false });
  if (!(adapter instanceof type)) {
    throw new TypeError(`the app does not run ${type.name}`);
  }
  return adapter;
}

export function fakeMcpOf(app: INestApplicationContext): FakeMcp {
  return {
    disk: adapterOf(app, {
      token: MCP_DISK_PORT,
      type: InMemoryMcpDiskAdapter,
    }),
    gateway: adapterOf(app, {
      token: MCP_GATEWAY_PORT,
      type: FakeMcpGatewayAdapter,
    }),
    redirects: adapterOf(app, {
      token: MCP_REDIRECT_PORT,
      type: FakeMcpRedirectAdapter,
    }),
  };
}
