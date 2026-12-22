import { Inject, Injectable } from "@nestjs/common";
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
  servers: readonly McpServer[];
  flow: string;
  cwd: string;
  checkout: string;
}

export interface McpGrant {
  config: string;
  env: Record<string, string>;
}

@Injectable()
export class McpGrantService {
  private readonly revocations = new Map<string, McpAdmission["revoke"]>();

  public constructor(
    @Inject(MCP_GATEWAY_PORT) private readonly gateway: McpGatewayPort,
    private readonly processes: ProcessService,
    private readonly secrets: FlowSecretService,
    private readonly signIns: McpSignInService,
    private readonly approvals: McpApprovalService,
    private readonly logging: LoggingService,
  ) {}

  public async grant(request: McpGrantRequest): Promise<McpGrant | null> {
    if (request.servers.length === 0) {
      return null;
    }
    await this.revoke(request.id);
    const admitted = await this.admitted(request).catch(
      async (error: unknown) => {
        await this.revoke(request.id);
        throw error;
      },
    );
    if (admitted === null) {
      return null;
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
      config: JSON.stringify({ mcpServers }),
      env: { [STEP_TOKEN_VARIABLE]: token },
    };
  }

  public async revoke(id: string): Promise<void> {
    const revoked = this.revocations.get(id) ?? null;
    this.revocations.delete(id);
    await revoked?.();
    await this.processes.reapOwner({ kind: "mcp-server", id });
  }

  public granted(id: string): boolean {
    return this.revocations.has(id);
  }

  private async admitted(
    request: McpGrantRequest,
  ): Promise<{ admission: McpAdmission; names: string[] } | null> {
    const routes = new Map<string, McpRoute>();
    for (const server of request.servers) {
      const route = await this.routeOf(server, request);
      if (route !== null) {
        routes.set(server.name, route);
      }
    }
    if (routes.size === 0) {
      return null;
    }
    const admission = await this.gateway.admit(routes);
    this.revocations.set(request.id, admission.revoke);
    return { admission, names: [...routes.keys()] };
  }

  private async routeOf(
    server: McpServer,
    request: McpGrantRequest,
  ): Promise<McpRoute | null> {
    if (server.kind === "remote") {
      return {
        kind: "remote",
        url: server.url,
        bearer: () => this.signIns.bearerOf(server.url),
      };
    }
    const exchange = await this.started(server, request);
    return exchange === null ? null : { kind: "local", exchange };
  }

  private async started(
    server: LocalMcpServer,
    { id, flow, cwd, checkout }: McpGrantRequest,
  ): Promise<McpStdioExchange["exchange"] | null> {
    const { env } = await this.secrets.environmentFor({
      flow,
      names: server.secrets,
    });
    if (!(await this.approvals.approved(server, { checkout, worktree: cwd }))) {
      this.logging.warn("an MCP server changed since it was approved", {
        context: "mcp-grant",
        server: server.name,
      });
      return null;
    }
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
        server: server.name,
        exit,
      });
    });
    return (message) => exchange.exchange(message);
  }
}
