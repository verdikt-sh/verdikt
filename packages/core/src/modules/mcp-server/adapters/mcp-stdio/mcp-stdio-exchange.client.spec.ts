import { McpStdioExchange } from "@repo/core/modules/mcp-server/adapters/mcp-stdio/mcp-stdio-exchange.client";
import { describe, expect, it } from "vitest";

const encoder = new TextEncoder();

function withServer(): { exchange: McpStdioExchange; written: string[] } {
  const written: string[] = [];
  const exchange = new McpStdioExchange({
    write: (text) => {
      written.push(text);
    },
  });
  return { exchange, written };
}

describe("McpStdioExchange", () => {
  it("answers a request with the line of the server that carries its id, even split across pieces", async () => {
    const { exchange, written } = withServer();

    const answer = exchange.exchange(
      JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }),
    );
    exchange.received(
      encoder.encode('{"jsonrpc":"2.0","id":3,"result":{}}\n{"jsonrpc":"2.0",'),
    );
    exchange.received(encoder.encode('"id":7,"result":{"tools":[]}}\n'));

    expect(await answer).toBe('{"jsonrpc":"2.0","id":7,"result":{"tools":[]}}');
    expect(written).toEqual([
      '{"jsonrpc":"2.0","id":7,"method":"tools/list"}\n',
    ]);
  });

  it("writes a notification on one line and answers it with nothing", async () => {
    const { exchange, written } = withServer();

    const answer = await exchange.exchange(
      '{\n "jsonrpc": "2.0",\n "method": "notifications/initialized"\n}',
    );

    expect(answer).toBeNull();
    expect(written).toEqual([
      '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
    ]);
  });

  it("refuses a request the server sends, and answers every request left with an error once the server ended", async () => {
    const { exchange, written } = withServer();
    const answer = exchange.exchange(
      JSON.stringify({ jsonrpc: "2.0", id: "a", method: "tools/call" }),
    );

    exchange.received(
      encoder.encode('{"jsonrpc":"2.0","id":9,"method":"roots/list"}\n'),
    );
    exchange.ended();

    expect(JSON.parse(written[1] ?? "")).toMatchObject({
      id: 9,
      error: { code: -32_601 },
    });
    expect(JSON.parse((await answer) ?? "")).toMatchObject({
      id: "a",
      error: { message: "The MCP server ended." },
    });
  });
});
