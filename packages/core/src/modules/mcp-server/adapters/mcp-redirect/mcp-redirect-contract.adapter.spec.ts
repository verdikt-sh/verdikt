import { FakeMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/fake-mcp-redirect.adapter";
import type {
  McpRedirect,
  McpRedirectPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";
import { NodeHttpMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/node-http-mcp-redirect.adapter";
import { describe, expect, it } from "vitest";

interface Page {
  port: McpRedirectPort;
  send(redirect: McpRedirect, query: string): Promise<void>;
}

function nodePage(): Page {
  return {
    port: new NodeHttpMcpRedirectAdapter(),
    send: async (redirect, query) => {
      await fetch(`${redirect.url}?${query}`);
    },
  };
}

function fakePage(): Page {
  const port = new FakeMcpRedirectAdapter();
  return {
    port,
    send: async (_redirect, query) => {
      const params = new URLSearchParams(query);
      const code = params.get("code");
      port.answer(
        params.get("state") ?? "",
        code === null ? null : { code, issuer: params.get("iss") },
      );
    },
  };
}

describe.each([
  { name: "NodeHttpMcpRedirectAdapter", page: nodePage },
  { name: "FakeMcpRedirectAdapter", page: fakePage },
])("$name", ({ page }) => {
  it("gives the code and the issuer the sign-in page sends back with its state", async () => {
    const { port, send } = page();
    const redirect = await port.open("state-1");

    await send(redirect, "code=abc&state=state-1&iss=https%3A%2F%2Fid.example");

    await expect(redirect.callback).resolves.toEqual({
      code: "abc",
      issuer: "https://id.example",
    });
  });

  it("ignores a code sent back with another state, and keeps waiting for its own", async () => {
    const { port, send } = page();
    const redirect = await port.open("state-1");

    await send(redirect, "code=forged&state=other");
    await send(redirect, "code=abc&state=state-1");

    await expect(redirect.callback).resolves.toEqual({
      code: "abc",
      issuer: null,
    });
  });

  it("gives no code when the page answers its state without one", async () => {
    const { port, send } = page();
    const redirect = await port.open("state-1");

    await send(redirect, "error=access_denied&state=state-1");

    await expect(redirect.callback).resolves.toBeNull();
  });

  it("gives no code once closed", async () => {
    const { port } = page();
    const redirect = await port.open("state-1");

    redirect.close();

    await expect(redirect.callback).resolves.toBeNull();
  });
});

describe("NodeHttpMcpRedirectAdapter", () => {
  it("gives no code once the deadline passes", async () => {
    const redirect = await new NodeHttpMcpRedirectAdapter({
      deadlineMs: 10,
    }).open("state-1");

    await expect(redirect.callback).resolves.toBeNull();
  });

  it("refuses a code sent back with another state", async () => {
    const redirect = await new NodeHttpMcpRedirectAdapter().open("state-1");

    const page = await fetch(`${redirect.url}?code=abc&state=other`);

    expect(page.status).toBe(400);
    redirect.close();
  });
});
