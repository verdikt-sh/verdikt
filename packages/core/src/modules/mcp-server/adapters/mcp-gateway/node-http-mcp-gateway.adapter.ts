import { createHash, randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { OnModuleDestroy } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  MCP_GATEWAY_PATH,
  type McpAdmission,
  type McpAdmissionInput,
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

interface Asked {
  runId: string;
  sessionId: string;
  server: string;
  route: McpRoute;
}

interface Forwarded {
  request: IncomingMessage;
  response: ServerResponse;
  route: Extract<McpRoute, { kind: "remote" }>;
}

interface Answered {
  request: IncomingMessage;
  response: ServerResponse;
  asked: Asked | null;
}

export interface NodeHttpMcpGatewayOptions {
  fetch?: Fetch;
}

const SERVER_ERROR = -32000;

function digestOf(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function serverIn(url: string): string {
  const name = url.slice(MCP_GATEWAY_PATH.length).split(/[/?]/u)[0] ?? "";
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function hasLeft(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      ("code" in error && error.code === "ERR_STREAM_PREMATURE_CLOSE"))
  );
}

function refuse(response: ServerResponse, status: number): void {
  response.writeHead(status).end();
}

function unreachable(server: string | null): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: null,
    error: {
      code: SERVER_ERROR,
      message:
        server === null
          ? "Verdikt could not answer this request."
          : `Verdikt could not reach the MCP server ${server}.`,
    },
  });
}

export class NodeHttpMcpGatewayAdapter
  implements McpGatewayPort, OnModuleDestroy
{
  private readonly admitted = new Map<string, McpAdmissionInput>();
  private readonly fetch: Fetch;
  private listening: Promise<string> | null = null;
  private server: Server | null = null;
  private closed = false;

  public constructor(
    private readonly logger: Pick<LoggerPort, "warn">,
    options: NodeHttpMcpGatewayOptions = {},
  ) {
    this.fetch = options.fetch ?? fetch;
  }

  public async admit(input: McpAdmissionInput): Promise<McpAdmission> {
    const url = await this.listen();
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const digest = digestOf(token);
    this.admitted.set(digest, input);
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
      const asked = this.askedBy(request);
      void this.answer({ request, response, asked }).catch((error: unknown) => {
        this.failed(asked, error);
        if (!response.headersSent) {
          response
            .writeHead(502, { "content-type": JSON_TYPE })
            .end(unreachable(asked?.server ?? null));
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

  private failed(asked: Asked | null, error: unknown): void {
    if (hasLeft(error)) {
      return;
    }
    this.logger.warn("a request of a step to an MCP server failed", {
      context: "mcp-gateway",
      runId: asked?.runId ?? null,
      sessionId: asked?.sessionId ?? null,
      server: asked?.server ?? null,
      error: error instanceof Error ? error.name : "unknown",
    });
  }

  private async answer({ request, response, asked }: Answered): Promise<void> {
    if (asked === null) {
      request.resume();
      const url = request.url ?? "";
      refuse(response, url.startsWith(MCP_GATEWAY_PATH) ? 403 : 404);
      return;
    }
    const { route } = asked;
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

  private askedBy(request: IncomingMessage): Asked | null {
    const url = request.url ?? "";
    const token = BEARER.exec(request.headers.authorization ?? "")?.[1] ?? null;
    if (!url.startsWith(MCP_GATEWAY_PATH) || token === null) {
      return null;
    }
    const admitted = this.admitted.get(digestOf(token)) ?? null;
    const server = serverIn(url);
    const route = admitted?.routes.get(server) ?? null;
    return admitted === null || route === null
      ? null
      : {
          runId: admitted.runId,
          sessionId: admitted.sessionId,
          server,
          route,
        };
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
    await pipeline(Readable.from(answer.body), response);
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
