import { createServer, type ServerResponse } from "node:http";

import {
  MCP_SIGN_IN_DEADLINE_MS,
  type McpCallback,
  type McpRedirect,
  type McpRedirectPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";

const CALLBACK_PATH = "/callback";

const SIGNED_IN_PAGE =
  "<!doctype html><meta charset=utf-8><title>Verdikt</title><p>Signed in. You can close this tab and go back to Verdikt.</p>";
const REFUSED_PAGE =
  "<!doctype html><meta charset=utf-8><title>Verdikt</title><p>The sign-in did not finish. Go back to Verdikt and try again.</p>";

interface Answer {
  status: number;
  page: string;
}

const NOT_FOUND: Answer = { status: 404, page: REFUSED_PAGE };
const REFUSED: Answer = { status: 400, page: REFUSED_PAGE };
const SIGNED_IN: Answer = { status: 200, page: SIGNED_IN_PAGE };

function answer(response: ServerResponse, { status, page }: Answer): void {
  response.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(page);
}

export class NodeHttpMcpRedirectAdapter implements McpRedirectPort {
  public constructor(
    private readonly options: { deadlineMs: number } = {
      deadlineMs: MCP_SIGN_IN_DEADLINE_MS,
    },
  ) {}

  public async open(state: string): Promise<McpRedirect> {
    const callback = Promise.withResolvers<McpCallback | null>();
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== CALLBACK_PATH) {
        answer(response, NOT_FOUND);
        return;
      }
      if (url.searchParams.get("state") !== state) {
        answer(response, REFUSED);
        return;
      }
      const code = url.searchParams.get("code");
      if (code === null) {
        answer(response, REFUSED);
        settle(null);
        return;
      }
      answer(response, SIGNED_IN);
      settle({ code, issuer: url.searchParams.get("iss") });
    });
    const timer = setTimeout(() => settle(null), this.options.deadlineMs);
    timer.unref();
    function settle(value: McpCallback | null): void {
      clearTimeout(timer);
      callback.resolve(value);
      server.close();
      server.closeAllConnections();
    }
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      settle(null);
      throw new Error("the sign-in page has no port");
    }
    const { port } = address;
    return {
      url: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
      callback: callback.promise,
      close: () => settle(null),
    };
  }
}
