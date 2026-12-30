import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  MCP_GATEWAY_PATH,
  MCP_GATEWAY_PORT,
  type McpAdmission,
  type McpGatewayPort,
  type McpRoute,
} from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";
import { McpStdioExchange } from "@repo/core/modules/mcp-server/adapters/mcp-stdio/mcp-stdio-exchange.client";
import type {
  LocalMcpServer,
  McpServer,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { McpApprovalService } from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
import { McpSignInService } from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
import { ProcessService } from "@repo/core/modules/process/process.service";

export const STEP_TOKEN_VARIABLE = "VERDIKT_MCP_TOKEN";

const LOCAL_SERVER_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export interface McpGrantRequest {
  id: string;
  runId: string;
  taskId: string;
  servers: readonly McpServer[];
  flow: string;
  cwd: string;
  checkout: string;
}

export interface McpGrant {
  config: string;
  env: Record<string, string>;
}

export type McpGrantOutcome =
  | ({ kind: "open" } & McpGrant)
  | { kind: "none" }
  | { kind: "closed" }
  | { kind: "failed"; reason: string; err: unknown };

interface GrantStart {
  id: string;
  revoked: boolean;
}

type Launch =
  | Extract<McpGrantOutcome, { kind: "failed" }>
  | { kind: "changed" }
  | McpRoute;

type Admitted =
  | Extract<McpGrantOutcome, { kind: "none" | "closed" | "failed" }>
  | { kind: "admitted"; admission: McpAdmission; names: string[] };

@Injectable()
export class McpGrantService {
  private readonly starts = new Set<GrantStart>();
  private readonly queue = new KeyedQueue();
  private readonly revocations = new Map<string, McpAdmission["revoke"]>();

  public constructor(
    @Inject(MCP_GATEWAY_PORT) private readonly gateway: McpGatewayPort,
    private readonly processes: ProcessService,
    private readonly secrets: FlowSecretService,
    private readonly signIns: McpSignInService,
    private readonly approvals: McpApprovalService,
    private readonly logging: LoggingService,
  ) {}

  public async grant(request: McpGrantRequest): Promise<McpGrantOutcome> {
    const { id, servers } = request;
    if (servers.length === 0) {
      return { kind: "none" };
    }
    this.close(id);
    const start: GrantStart = { id, revoked: false };
    this.starts.add(start);
    try {
      return await this.queue.run(id, () => this.started(request, start));
    } finally {
      this.starts.delete(start);
    }
  }

  public revoke(id: string): Promise<void> {
    this.close(id);
    return this.queue.run(id, () => this.released(id));
  }

  public granted(id: string): boolean {
    return (
      this.revocations.has(id) ||
      [...this.starts].some((each) => each.id === id)
    );
  }

  private close(id: string): void {
    for (const start of this.starts) {
      if (start.id === id) {
        start.revoked = true;
      }
    }
  }

  private async released(id: string): Promise<void> {
    const revoked = this.revocations.get(id) ?? null;
    this.revocations.delete(id);
    await revoked?.();
    await this.processes.reapOwner({ kind: "mcp-server", id });
  }

  private async started(
    request: McpGrantRequest,
    start: GrantStart,
  ): Promise<McpGrantOutcome> {
    const { id } = request;
    await this.released(id);
    const admitted = await this.admitted(request, start).catch(
      async (error: unknown) => {
        await this.released(id);
        throw error;
      },
    );
    if (admitted.kind !== "admitted" || start.revoked) {
      await this.released(id);
      return admitted.kind === "admitted" ? { kind: "closed" } : admitted;
    }
    const { url, token } = admitted.admission;
    const mcpServers = Object.fromEntries(
      admitted.names.map((name) => [
        name,
        {
          type: "http",
          url: `${url}${MCP_GATEWAY_PATH}${encodeURIComponent(name)}`,
          headers: { Authorization: `Bearer \${${STEP_TOKEN_VARIABLE}}` },
        },
      ]),
    );
    return {
      kind: "open",
      config: JSON.stringify({ mcpServers }),
      env: { [STEP_TOKEN_VARIABLE]: token },
    };
  }

  private async admitted(
    request: McpGrantRequest,
    start: GrantStart,
  ): Promise<Admitted> {
    const routes = new Map<string, McpRoute>();
    for (const server of request.servers) {
      if (start.revoked) {
        return { kind: "closed" };
      }
      const route = await this.routeOf(server, request);
      if (route.kind === "failed") {
        return route;
      }
      if (route.kind !== "changed") {
        routes.set(server.name, route);
      }
    }
    if (start.revoked) {
      return { kind: "closed" };
    }
    if (routes.size === 0) {
      return { kind: "none" };
    }
    const { id: sessionId, runId } = request;
    const admission = await this.gateway.admit({ runId, sessionId, routes });
    this.revocations.set(sessionId, admission.revoke);
    return { kind: "admitted", admission, names: [...routes.keys()] };
  }

  private async routeOf(
    server: McpServer,
    request: McpGrantRequest,
  ): Promise<Launch> {
    if (server.kind === "remote") {
      return {
        kind: "remote",
        url: server.url,
        bearer: () => this.signIns.bearerOf(server.url),
      };
    }
    const { env, missing, unreadable } = await this.secrets.environmentFor({
      from: { taskId: request.taskId },
      flow: request.flow,
      names: server.secrets,
    });
    const place = { checkout: request.checkout, worktree: request.cwd };
    if (!(await this.approvals.approved(server, place))) {
      this.logging.warn("an MCP server changed since it was approved", {
        context: "mcp-grant",
        runId: request.runId,
        sessionId: request.id,
        server: server.name,
      });
      return { kind: "changed" };
    }
    if (missing.length > 0) {
      const why = unreadable
        ? "Verdikt could not read the secrets kept on this device. Unlock the keychain, or enter them again"
        : `Verdikt could not find ${missing.join(", ")}. Add ${missing.length === 1 ? "it" : "them"}`;
      return {
        kind: "failed",
        reason: `The MCP server ${server.name} did not start: ${why} in Settings › Secrets, then retry the step.`,
        err: null,
      };
    }
    try {
      const exchange = await this.launched(server, { ...request, env });
      return { kind: "local", exchange };
    } catch (error) {
      return {
        kind: "failed",
        reason: `The MCP server ${server.name} did not start: Verdikt could not run its command ${server.command}. Check it, then retry the step.`,
        err: error,
      };
    }
  }

  private async launched(
    server: LocalMcpServer,
    { id, runId, cwd, env }: McpGrantRequest & Pick<McpGrant, "env">,
  ): Promise<McpStdioExchange["exchange"]> {
    const writes: { write: (text: string) => void } = { write: () => {} };
    const exchange = new McpStdioExchange({
      write: (text) => writes.write(text),
    });
    const dialogue = await this.processes.openDialogue({
      owner: { kind: "mcp-server", id },
      command: server.command,
      args: [...server.args],
      cwd,
      env,
      timeoutMs: LOCAL_SERVER_TIMEOUT_MS,
      onOutput: (piece) => {
        if (piece.stream === "out") {
          exchange.received(piece.bytes);
        }
      },
    });
    writes.write = (text) => dialogue.write(text);
    void dialogue.exited.then((exit) => {
      exchange.ended();
      this.logging.info("MCP server ended", {
        context: "mcp-grant",
        runId,
        sessionId: id,
        server: server.name,
        exit,
      });
    });
    return (message) => exchange.exchange(message);
  }
}
