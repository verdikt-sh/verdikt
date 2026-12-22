import type { McpRoute } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";
import { NodeHttpMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/node-http-mcp-gateway.adapter";
import { afterEach, describe, expect, it } from "vitest";

const LIST = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

interface Forwarded {
  url: string;
  authorization: string | null;
}

function localRoutes(): ReadonlyMap<string, McpRoute> {
  return new Map<string, McpRoute>([
    [
      "files",
      {
        kind: "local",
        exchange: (message) =>
          Promise.resolve(
            message === LIST
              ? JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [] } })
              : null,
          ),
      },
    ],
  ]);
}

function post(
  url: string,
  { token, body }: { token: string; body: string },
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body,
  });
}

describe("NodeHttpMcpGatewayAdapter", () => {
  let gateway: NodeHttpMcpGatewayAdapter | null = null;

  afterEach(async () => {
    const closing = gateway;
    gateway = null;
    await closing?.onModuleDestroy();
  });

  it("answers a request to a local server with the line it replied, and a notification with 202", async () => {
    gateway = new NodeHttpMcpGatewayAdapter();
    const { url, token } = await gateway.admit(localRoutes());

    const answer = await post(`${url}/mcp/files`, { token, body: LIST });
    const notified = await post(`${url}/mcp/files`, {
      token,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/x" }),
    });

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { tools: [] },
    });
    expect(notified.status).toBe(202);
  });

  it("admits nothing more once it is closed", async () => {
    const closed = new NodeHttpMcpGatewayAdapter();
    await closed.admit(localRoutes());
    await closed.onModuleDestroy();

    await expect(closed.admit(localRoutes())).rejects.toThrow(
      "the MCP gateway is closed",
    );
  });

  it("forwards a request to a remote server with the bearer of its sign-in, never the step's token", async () => {
    const forwarded: Forwarded[] = [];
    gateway = new NodeHttpMcpGatewayAdapter({
      fetch: (input, init) => {
        forwarded.push({
          url: input instanceof Request ? input.url : input.toString(),
          authorization: new Headers(init?.headers).get("authorization"),
        });
        return Promise.resolve(
          new Response(LIST, {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      },
    });
    const { url, token } = await gateway.admit(
      new Map<string, McpRoute>([
        [
          "linear",
          {
            kind: "remote",
            url: "https://mcp.linear.app/mcp",
            bearer: () => Promise.resolve("oauth-access"),
          },
        ],
      ]),
    );

    const answer = await post(`${url}/mcp/linear`, {
      token,
      body: LIST,
    });

    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe(LIST);
    expect(forwarded).toEqual([
      {
        url: "https://mcp.linear.app/mcp",
        authorization: "Bearer oauth-access",
      },
    ]);
  });
});
