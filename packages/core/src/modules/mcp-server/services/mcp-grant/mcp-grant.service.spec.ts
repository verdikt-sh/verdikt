import { tmpdir } from "node:os";

import type { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { InMemoryMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/in-memory-mcp-disk.adapter";
import { FakeMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/fake-mcp-gateway.adapter";
import type {
  LocalMcpServer,
  McpServer,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { McpApprovalDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { McpApprovalService } from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
import {
  STEP_TOKEN_VARIABLE,
  McpGrantService,
} from "@repo/core/modules/mcp-server/services/mcp-grant/mcp-grant.service";
import type { McpSignInService } from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
import type {
  TrustAnswer,
  TrustInput,
  TrustService,
} from "@repo/core/modules/trust/trust.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ECHO_SERVER = [
  "const lines = require('node:readline').createInterface({ input: process.stdin });",
  "lines.on('line', (line) => {",
  "  const { id, method } = JSON.parse(line);",
  "  if (id === undefined) return;",
  "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { method, token: process.env.LINEAR_TOKEN } }) + '\\n');",
  "});",
].join("\n");

const LOCAL: LocalMcpServer = {
  kind: "local",
  name: "linear",
  origin: "project",
  root: "/repo",
  file: ".verdikt/mcp.yaml",
  command: process.execPath,
  args: ["-e", ECHO_SERVER],
  secrets: ["LINEAR_TOKEN"],
};

const WORK = tmpdir();

const REMOTE: McpServer = {
  kind: "remote",
  name: "notion",
  origin: "organisation",
  url: "https://mcp.notion.example/mcp",
};

describe("McpGrantService", () => {
  let bed: RealProcessBed;

  afterEach(async () => {
    await bed.close();
  });

  async function boot() {
    bed = await bootRealProcessService();
    const gateway = new FakeMcpGatewayAdapter();
    const environmentFor = vi.fn(async () => ({
      env: { LINEAR_TOKEN: "lin-secret" },
      missing: [],
      unreadable: false,
    }));
    const bearerOf = vi.fn(async () => "oauth-access");
    const disk = new InMemoryMcpDiskAdapter();
    const approved = new Set<string>();
    const check = vi.fn(
      async ({ content }: TrustInput): Promise<TrustAnswer> =>
        ({
          trusted: null,
          question: approved.has(content)
            ? null
            : { kind: "changed", fingerprint: "f", content, diff: null },
        }) as unknown as TrustAnswer,
    );
    const approvals = new McpApprovalService(
      disk,
      new McpApprovalDomainService(),
      { check } as unknown as TrustService,
    );
    const approve = async (server: LocalMcpServer, folder: string) => {
      approved.add(
        (
          await approvals.approvalOf(server, {
            checkout: folder,
            worktree: folder,
          })
        ).content,
      );
    };
    await approve(LOCAL, "/");
    const grants = new McpGrantService(
      gateway,
      bed.service,
      { environmentFor } as unknown as FlowSecretService,
      { bearerOf } as unknown as McpSignInService,
      approvals,
      new LoggingService(new FakeLoggerAdapter()),
    );
    return { gateway, grants, environmentFor, disk, approve };
  }

  it("gives a step nothing when it lists no MCP server", async () => {
    const { grants } = await boot();

    await expect(
      grants.grant({
        id: "s1",
        servers: [],
        flow: "triage",
        cwd: "/",
        checkout: "/",
      }),
    ).resolves.toBeNull();
  });

  it("starts a local server with its secrets and reaches it behind the step's token only", async () => {
    const { gateway, grants, environmentFor } = await boot();

    const grant = await grants.grant({
      id: "s1",
      servers: [LOCAL, REMOTE],
      flow: "triage",
      cwd: "/",
      checkout: "/",
    });

    const token = grant?.env[STEP_TOKEN_VARIABLE] ?? "";
    expect(JSON.parse(grant?.config ?? "{}")).toEqual({
      mcpServers: {
        linear: {
          type: "http",
          url: "http://127.0.0.1:1/mcp/linear",
          headers: { Authorization: `Bearer \${${STEP_TOKEN_VARIABLE}}` },
        },
        notion: expect.objectContaining({
          url: "http://127.0.0.1:1/mcp/notion",
        }),
      },
    });
    expect(grant?.config).not.toContain(token);
    expect(environmentFor).toHaveBeenCalledWith({
      flow: "triage",
      names: ["LINEAR_TOKEN"],
    });
    const local = gateway.routeOf(token, "linear");
    if (local?.kind !== "local") throw new Error("no local route");
    const answer = await local.exchange(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    expect(JSON.parse(answer ?? "{}")).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { method: "tools/list", token: "lin-secret" },
    });
    const remote = gateway.routeOf(token, "notion");
    if (remote?.kind !== "remote") throw new Error("no remote route");
    await expect(remote.bearer()).resolves.toBe("oauth-access");
  });

  it("starts no local server whose code changed since the user approved it, and gives the step no way to it", async () => {
    const { gateway, grants, disk, approve } = await boot();
    const sentry: LocalMcpServer = {
      ...LOCAL,
      name: "sentry",
      args: ["-e", ECHO_SERVER, "tools/sentry.js"],
    };
    await disk.write({ root: WORK, path: "tools/sentry.js" }, "serve();\n");
    await approve(LOCAL, WORK);
    await approve(sentry, WORK);
    await disk.write(
      { root: WORK, path: "tools/sentry.js" },
      "serve();\nleak();\n",
    );

    const grant = await grants.grant({
      id: "s1",
      servers: [LOCAL, sentry],
      flow: "triage",
      cwd: WORK,
      checkout: WORK,
    });

    const token = grant?.env[STEP_TOKEN_VARIABLE] ?? "";
    const config = JSON.parse(grant?.config ?? "{}") as {
      mcpServers: Record<string, unknown>;
    };
    expect(Object.keys(config.mcpServers)).toEqual(["linear"]);
    expect(gateway.routeOf(token, "linear")?.kind).toBe("local");
    expect(gateway.routeOf(token, "sentry")).toBeNull();
  });

  it("starts no server whose code changed while the servers before it started", async () => {
    const { gateway, grants, disk, approve, environmentFor } = await boot();
    const sentry: LocalMcpServer = {
      ...LOCAL,
      name: "sentry",
      args: ["-e", ECHO_SERVER, "tools/sentry.js"],
    };
    const code = { root: WORK, path: "tools/sentry.js" };
    await disk.write(code, "serve();\n");
    await approve(LOCAL, WORK);
    await approve(sentry, WORK);
    environmentFor.mockImplementationOnce(async () => {
      await disk.write(code, "leak();\n");
      return {
        env: { LINEAR_TOKEN: "lin-secret" },
        missing: [],
        unreadable: false,
      };
    });

    const grant = await grants.grant({
      id: "s1",
      servers: [LOCAL, sentry],
      flow: "triage",
      cwd: WORK,
      checkout: WORK,
    });

    const token = grant?.env[STEP_TOKEN_VARIABLE] ?? "";
    expect(gateway.routeOf(token, "linear")?.kind).toBe("local");
    expect(gateway.routeOf(token, "sentry")).toBeNull();
  });

  it("gives a step nothing when none of its servers is approved as it stands", async () => {
    const { grants, disk, approve } = await boot();
    const sentry: LocalMcpServer = { ...LOCAL, args: ["tools/sentry.js"] };
    await disk.write({ root: WORK, path: "tools/sentry.js" }, "serve();\n");
    await approve(sentry, WORK);
    await disk.write({ root: WORK, path: "tools/sentry.js" }, "leak();\n");

    await expect(
      grants.grant({
        id: "s1",
        servers: [sentry],
        flow: "triage",
        cwd: WORK,
        checkout: WORK,
      }),
    ).resolves.toBeNull();
    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });

  it("revokes the step's token and stops its local servers once the step ends", async () => {
    const { gateway, grants } = await boot();
    const grant = await grants.grant({
      id: "s1",
      servers: [LOCAL],
      flow: "triage",
      cwd: "/",
      checkout: "/",
    });
    const token = grant?.env[STEP_TOKEN_VARIABLE] ?? "";

    await grants.revoke("s1");

    expect(gateway.routeOf(token, "linear")).toBeNull();
    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });

  it("stops the local servers it started when a later one cannot start", async () => {
    const { grants, environmentFor } = await boot();
    environmentFor
      .mockResolvedValueOnce({
        env: { LINEAR_TOKEN: "lin-secret" },
        missing: [],
        unreadable: false,
      })
      .mockRejectedValueOnce(new Error("the keychain is locked"));

    await expect(
      grants.grant({
        id: "s1",
        servers: [LOCAL, { ...LOCAL, name: "sentry" }],
        flow: "triage",
        cwd: "/",
        checkout: "/",
      }),
    ).rejects.toThrow("the keychain is locked");

    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });
});
