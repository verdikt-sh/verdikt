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
  type McpGrantOutcome,
  McpGrantService,
  STEP_TOKEN_VARIABLE,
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
  origin: "personal",
  url: "https://mcp.notion.example/mcp",
};

const REQUEST = {
  id: "s1",
  runId: "run-1",
  taskId: "task-1",
  servers: [LOCAL],
  flow: "triage",
  cwd: "/",
  checkout: "/",
};

function openIn(outcome: McpGrantOutcome) {
  if (outcome.kind !== "open") {
    throw new Error(`the grant is ${outcome.kind}`);
  }
  return outcome;
}

function tokenOf({ env }: { env: Record<string, string> }): string {
  return env[STEP_TOKEN_VARIABLE] ?? "";
}

describe("McpGrantService", () => {
  let bed: RealProcessBed;

  afterEach(async () => {
    await bed.close();
  });

  async function boot() {
    bed = await bootRealProcessService();
    const gateway = new FakeMcpGatewayAdapter();
    const logger = new FakeLoggerAdapter();
    const environmentFor = vi.fn<
      () => Promise<{
        env: Record<string, string>;
        missing: string[];
        unreadable: boolean;
      }>
    >(async () => ({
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
      new LoggingService(logger),
    );
    return { gateway, grants, environmentFor, logger, disk, approve };
  }

  it("gives a step nothing when it lists no MCP server", async () => {
    const { grants } = await boot();

    await expect(
      grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [],
        flow: "triage",
        cwd: "/",
        checkout: "/",
      }),
    ).resolves.toEqual({ kind: "none" });
  });

  it("starts a local server with its secrets and reaches it behind the step's token only", async () => {
    const { gateway, grants, environmentFor } = await boot();

    const grant = openIn(
      await grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [LOCAL, REMOTE],
        flow: "triage",
        cwd: "/",
        checkout: "/",
      }),
    );

    const token = grant.env[STEP_TOKEN_VARIABLE] ?? "";
    expect(JSON.parse(grant.config)).toEqual({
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
    expect(grant.config).not.toContain(token);
    expect(environmentFor).toHaveBeenCalledWith({
      flow: "triage",
      names: ["LINEAR_TOKEN"],
      from: { taskId: "task-1" },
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

  it("still starts, for a run under way, the approved server an organisation's file declared", async () => {
    const { gateway, grants, approve } = await boot();
    const frozen: LocalMcpServer = {
      ...LOCAL,
      origin: "organisation",
      root: "/data/organisation-plugins/northwind",
      file: "mcp.yaml",
    };
    await approve(frozen, "/");

    const { env } = openIn(
      await grants.grant({ ...REQUEST, servers: [frozen] }),
    );

    expect(gateway.routeOf(tokenOf({ env }), "linear")).toMatchObject({
      kind: "local",
    });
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

    const grant = openIn(
      await grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [LOCAL, sentry],
        flow: "triage",
        cwd: WORK,
        checkout: WORK,
      }),
    );

    const token = tokenOf(grant);
    const config = JSON.parse(grant.config) as {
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

    const grant = openIn(
      await grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [LOCAL, sentry],
        flow: "triage",
        cwd: WORK,
        checkout: WORK,
      }),
    );

    const token = tokenOf(grant);
    expect(gateway.routeOf(token, "linear")?.kind).toBe("local");
    expect(gateway.routeOf(token, "sentry")).toBeNull();
  });

  it("gives a step nothing when none of its servers is approved as it stands", async () => {
    const { grants, disk, approve, logger } = await boot();
    const sentry: LocalMcpServer = { ...LOCAL, args: ["tools/sentry.js"] };
    await disk.write({ root: WORK, path: "tools/sentry.js" }, "serve();\n");
    await approve(sentry, WORK);
    await disk.write({ root: WORK, path: "tools/sentry.js" }, "leak();\n");

    await expect(
      grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [sentry],
        flow: "triage",
        cwd: WORK,
        checkout: WORK,
      }),
    ).resolves.toEqual({ kind: "none" });
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "an MCP server changed since it was approved",
      }),
    );
    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });

  it("revokes the step's token and stops its local servers once the step ends", async () => {
    const { gateway, grants } = await boot();
    const grant = openIn(
      await grants.grant({
        id: "s1",
        runId: "run-1",
        taskId: "task-1",
        servers: [LOCAL],
        flow: "triage",
        cwd: "/",
        checkout: "/",
      }),
    );
    const token = grant.env[STEP_TOKEN_VARIABLE] ?? "";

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
        runId: "run-1",
        taskId: "task-1",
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

  it("leaves no server and no token behind when the step ends while its servers start", async () => {
    const { gateway, grants, environmentFor } = await boot();
    const second = Promise.withResolvers<{
      env: { LINEAR_TOKEN: string };
      missing: never[];
      unreadable: boolean;
    }>();
    environmentFor
      .mockResolvedValueOnce({
        env: { LINEAR_TOKEN: "lin-secret" },
        missing: [],
        unreadable: false,
      })
      .mockReturnValueOnce(second.promise);
    const admit = vi.spyOn(gateway, "admit");
    const granting = grants.grant({
      id: "s1",
      runId: "run-1",
      taskId: "task-1",
      servers: [LOCAL, { ...LOCAL, name: "sentry" }],
      flow: "triage",
      cwd: "/",
      checkout: "/",
    });
    await vi.waitFor(() => {
      expect(environmentFor).toHaveBeenCalledTimes(2);
    });

    expect(grants.granted("s1")).toBe(true);
    const revoking = grants.revoke("s1");
    second.resolve({
      env: { LINEAR_TOKEN: "lin-secret" },
      missing: [],
      unreadable: false,
    });

    await expect(granting).resolves.toEqual({ kind: "closed" });
    await revoking;
    expect(admit).not.toHaveBeenCalled();
    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });

  it("takes the token back when the step ends while the gateway admits it", async () => {
    const { gateway, grants } = await boot();
    const opened = Promise.withResolvers<void>();
    const admit = gateway.admit.bind(gateway);
    vi.spyOn(gateway, "admit").mockImplementation(async (admitted) => {
      await opened.promise;
      return admit(admitted);
    });
    const granting = grants.grant({
      id: "s1",
      runId: "run-1",
      taskId: "task-1",
      servers: [REMOTE],
      flow: "triage",
      cwd: "/",
      checkout: "/",
    });
    await vi.waitFor(() => {
      expect(gateway.admit).toHaveBeenCalledTimes(1);
    });

    const revoking = grants.revoke("s1");
    opened.resolve();

    await expect(granting).resolves.toEqual({ kind: "closed" });
    await revoking;
    expect(gateway.routeOf("fake-step-token-1", "notion")).toBeNull();
    expect(grants.granted("s1")).toBe(false);
  });

  it("names the run in the log of a local server that ends", async () => {
    const { grants, logger } = await boot();
    await grants.grant({
      id: "s1",
      runId: "run-1",
      taskId: "task-1",
      servers: [LOCAL],
      flow: "triage",
      cwd: "/",
      checkout: "/",
    });

    await grants.revoke("s1");

    await vi.waitFor(() => {
      expect(logger.entries).toContainEqual(
        expect.objectContaining({
          message: "MCP server ended",
          fields: expect.objectContaining({
            runId: "run-1",
            sessionId: "s1",
            server: "linear",
          }),
        }),
      );
    });
  });

  it("names the server whose command cannot run, and leaves nothing behind", async () => {
    const { gateway, grants, approve } = await boot();
    const sentry: LocalMcpServer = {
      ...LOCAL,
      name: "sentry",
      command: "/nowhere/sentry-mcp",
    };
    await approve(sentry, "/");
    const admit = vi.spyOn(gateway, "admit");

    const outcome = await grants.grant({
      ...REQUEST,
      servers: [LOCAL, sentry],
    });

    expect(outcome).toEqual({
      kind: "failed",
      reason:
        "The MCP server sentry did not start: Verdikt could not run its command /nowhere/sentry-mcp. Check it, then retry the step.",
      err: expect.any(Error),
    });
    expect(admit).not.toHaveBeenCalled();
    expect(grants.granted("s1")).toBe(false);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      false,
    );
  });

  it.each([
    [
      false,
      "The MCP server linear did not start: Verdikt could not find LINEAR_TOKEN. Add it in Settings › Secrets, then retry the step.",
    ],
    [
      true,
      "The MCP server linear did not start: Verdikt could not read the secrets kept on this device. Unlock the keychain, or enter them again in Settings › Secrets, then retry the step.",
    ],
  ])(
    "starts no server without its secret (secrets unreadable: %s)",
    async (unreadable, reason) => {
      const { grants, environmentFor } = await boot();
      const open = vi.spyOn(bed.service, "openDialogue");
      environmentFor.mockResolvedValueOnce({
        env: {},
        missing: ["LINEAR_TOKEN"],
        unreadable,
      });

      await expect(grants.grant(REQUEST)).resolves.toEqual({
        kind: "failed",
        reason,
        err: null,
      });
      expect(open).not.toHaveBeenCalled();
    },
  );

  it("counts a start as granted, and takes it back, from the moment it is asked", async () => {
    const { gateway, grants, environmentFor } = await boot();
    const admit = vi.spyOn(gateway, "admit");

    const granting = grants.grant(REQUEST);
    expect(grants.granted("s1")).toBe(true);
    const revoking = grants.revoke("s1");

    await expect(granting).resolves.toEqual({ kind: "closed" });
    await revoking;
    expect(environmentFor).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
    expect(grants.granted("s1")).toBe(false);
  });

  it("leaves the servers of a start asked after the revocation of the one before it", async () => {
    const { gateway, grants } = await boot();
    const first = openIn(await grants.grant(REQUEST));

    const revoking = grants.revoke("s1");
    const second = openIn(await grants.grant(REQUEST));
    await revoking;

    expect(gateway.routeOf(tokenOf(first), "linear")).toBeNull();
    expect(gateway.routeOf(tokenOf(second), "linear")).not.toBeNull();
    expect(grants.granted("s1")).toBe(true);
    expect(bed.service.isOwnerLive({ kind: "mcp-server", id: "s1" })).toBe(
      true,
    );
  });
});
