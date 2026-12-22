import { createHash, randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { Readable } from "node:stream";

import type { OnModuleDestroy } from "@nestjs/common";
import {
  MCP_GATEWAY_PATH,
  type McpAdmission,
  type McpGatewayPort,
  type McpRoute,
} from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";

const HOST = "127.0.0.1";
const TOKEN_BYTES = 32;
const BEARER = /^Bearer (\S+)$/u;
const JSON_TYPE = "application/json";

export const MCP_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

const FORWARDED_HEADERS = [
  "accept",
  "content-type",
  "last-event-id",
  "mcp-protocol-version",
  "mcp-session-id",
] as const;

const RETURNED_HEADERS = ["content-type", "mcp-session-id"] as const;

type Fetch = typeof fetch;

interface Forwarded {
  request: IncomingMessage;
  response: ServerResponse;
  route: Extract<McpRoute, { kind: "remote" }>;
}

export interface NodeHttpMcpGatewayOptions {
  fetch?: Fetch;
}

function digestOf(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function refuse(response: ServerResponse, status: number): void {
  response.writeHead(status).end();
}

export class NodeHttpMcpGatewayAdapter
  implements McpGatewayPort, OnModuleDestroy
{
  private readonly admitted = new Map<string, ReadonlyMap<string, McpRoute>>();
  private readonly fetch: Fetch;
  private listening: Promise<string> | null = null;
  private server: Server | null = null;
  private closed = false;

  public constructor(options: NodeHttpMcpGatewayOptions = {}) {
    this.fetch = options.fetch ?? fetch;
  }

  public async admit(
    routes: ReadonlyMap<string, McpRoute>,
  ): Promise<McpAdmission> {
    const url = await this.listen();
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const digest = digestOf(token);
    this.admitted.set(digest, routes);
    return {
      url,
      token,
      revoke: () => {
        this.admitted.delete(digest);
        return Promise.resolve();
      },
    };
  }

  public async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private listen(): Promise<string> {
    if (this.closed) {
      return Promise.reject(new Error("the MCP gateway is closed"));
    }
    this.listening ??= this.open().catch((error: unknown) => {
      this.listening = null;
      throw error;
    });
    return this.listening;
  }

  private async close(): Promise<void> {
    this.closed = true;
    await this.listening?.catch(() => null);
    const { server } = this;
    this.server = null;
    this.listening = null;
    this.admitted.clear();
    if (server === null) {
      return;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }

  private open(): Promise<string> {
    const server = createServer((request, response) => {
      void this.answer(request, response).catch(() => {
        if (!response.headersSent) {
          refuse(response, 502);
          return;
        }
        response.destroy();
      });
    });
    this.server = server;
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, HOST, () => {
        const address = server.address();
        if (address === null || typeof address === "string") {
          reject(new Error("the MCP gateway has no port"));
          return;
        }
        resolve(`http://${HOST}:${String(address.port)}`);
      });
    });
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const route = this.routeOf(request);
    if (route === null) {
      request.resume();
      const url = request.url ?? "";
      refuse(response, url.startsWith(MCP_GATEWAY_PATH) ? 403 : 404);
      return;
    }
    if (route.kind === "remote") {
      await this.forward({ request, response, route });
      return;
    }
    if (request.method !== "POST") {
      request.resume();
      refuse(response, 405);
      return;
    }
    const body = await this.bodyOf(request);
    if (body === null) {
      refuse(response, 413);
      return;
    }
    const reply = await route.exchange(body);
    if (reply === null) {
      refuse(response, 202);
      return;
    }
    response.writeHead(200, { "content-type": JSON_TYPE }).end(reply);
  }

  private routeOf(request: IncomingMessage): McpRoute | null {
    const url = request.url ?? "";
    const token = BEARER.exec(request.headers.authorization ?? "")?.[1] ?? null;
    if (!url.startsWith(MCP_GATEWAY_PATH) || token === null) {
      return null;
    }
    const name = decodeURIComponent(
      url.slice(MCP_GATEWAY_PATH.length).split(/[/?]/u)[0] ?? "",
    );
    return this.admitted.get(digestOf(token))?.get(name) ?? null;
  }

  private async forward({
    request,
    response,
    route,
  }: Forwarded): Promise<void> {
    const method = request.method ?? "GET";
    const body = method === "POST" ? await this.bodyOf(request) : null;
    if (method === "POST" && body === null) {
      refuse(response, 413);
      return;
    }
    if (method !== "POST") {
      request.resume();
    }
    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers[name];
      if (typeof value === "string") {
        headers.set(name, value);
      }
    }
    const bearer = await route.bearer();
    if (bearer !== null) {
      headers.set("authorization", `Bearer ${bearer}`);
    }
    const abort = new AbortController();
    response.once("close", () => {
      abort.abort();
    });
    const answer = await this.fetch(route.url, {
      method,
      headers,
      body,
      signal: abort.signal,
      redirect: "error",
    });
    const returned: Record<string, string> = {};
    for (const name of RETURNED_HEADERS) {
      const value = answer.headers.get(name);
      if (value !== null) {
        returned[name] = value;
      }
    }
    response.writeHead(answer.status, returned);
    if (answer.body === null) {
      response.end();
      return;
    }
    Readable.from(answer.body).pipe(response);
  }

  private bodyOf(request: IncomingMessage): Promise<string | null> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      request.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MCP_BODY_LIMIT_BYTES) {
          request.removeAllListeners("data");
          request.resume();
          resolve(null);
          return;
        }
        chunks.push(chunk);
      });
      request.once("end", () => {
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
      request.once("error", reject);
    });
  }
}
