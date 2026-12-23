import { FakeMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/fake-mcp-gateway.adapter";
import type {
  McpGatewayPort,
  McpRoute,
} from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";
import { NodeHttpMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/node-http-mcp-gateway.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it } from "vitest";

const LIST = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
const LISTED = JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [] } });

const ROUTES = new Map<string, McpRoute>([
  [
    "files",
    {
      kind: "local",
      exchange: (message) => Promise.resolve(message === LIST ? LISTED : null),
    },
  ],
]);

const ADMITTED = { runId: "run-1", sessionId: "s1", routes: ROUTES };

interface Asked {
  gateway: McpGatewayPort;
  url: string;
  token: string;
  server: string;
}

interface Contender {
  name: string;
  make: () => McpGatewayPort;
  ask: (asked: Asked) => Promise<string | null>;
}

const CONTENDERS: Contender[] = [
  {
    name: "NodeHttpMcpGatewayAdapter",
    make: () => new NodeHttpMcpGatewayAdapter(new FakeLoggerAdapter()),
    ask: async ({ url, token, server }) => {
      const answer = await fetch(`${url}/mcp/${server}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: LIST,
      }).catch(() => null);
      return answer?.status === 200 ? answer.text() : null;
    },
  },
  {
    name: "FakeMcpGatewayAdapter",
    make: () => new FakeMcpGatewayAdapter(),
    ask: ({ gateway, token, server }) => {
      if (!(gateway instanceof FakeMcpGatewayAdapter)) {
        throw new TypeError("the fake contender runs the fake gateway");
      }
      const route = gateway.routeOf(token, server);
      return route?.kind === "local"
        ? route.exchange(LIST)
        : Promise.resolve(null);
    },
  },
];

describe.each(CONTENDERS)("McpGatewayPort contract: $name", ({ make, ask }) => {
  let gateway: McpGatewayPort | null = null;

  afterEach(async () => {
    const closing = gateway;
    gateway = null;
    if (closing instanceof NodeHttpMcpGatewayAdapter) {
      await closing.onModuleDestroy();
    }
  });

  function opened(): McpGatewayPort {
    gateway = make();
    return gateway;
  }

  it("admits on the loopback address only, with a new token each time", async () => {
    const port = opened();
    const first = await port.admit(ADMITTED);
    const second = await port.admit(ADMITTED);

    expect(new URL(first.url).hostname).toBe("127.0.0.1");
    expect(first.token).not.toBe(second.token);
  });

  it("lets an admitted token reach the servers it was given, and no other", async () => {
    const port = opened();
    const { url, token } = await port.admit(ADMITTED);

    await expect(
      ask({ gateway: port, url, token, server: "files" }),
    ).resolves.toBe(LISTED);
    await expect(
      ask({ gateway: port, url, token, server: "linear" }),
    ).resolves.toBeNull();
    await expect(
      ask({ gateway: port, url, token: "other", server: "files" }),
    ).resolves.toBeNull();
  });

  it("lets a token reach nothing once revoked, and leaves the other tokens in", async () => {
    const port = opened();
    const first = await port.admit(ADMITTED);
    const second = await port.admit(ADMITTED);

    await first.revoke();

    await expect(
      ask({
        gateway: port,
        url: first.url,
        token: first.token,
        server: "files",
      }),
    ).resolves.toBeNull();
    await expect(
      ask({
        gateway: port,
        url: second.url,
        token: second.token,
        server: "files",
      }),
    ).resolves.toBe(LISTED);
  });
});
