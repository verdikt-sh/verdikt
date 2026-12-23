import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { NodeMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/node-mcp-disk.adapter";
import type { LocalMcpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { McpApprovalDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { McpApprovalService } from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
import type { TrustService } from "@repo/core/modules/trust/trust.service";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const BUNDLE = "x".repeat(256 * 1024 + 1);

describe("McpApprovalService, on real files", () => {
  let root: string;
  let elsewhere: string;
  let approvals: McpApprovalService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-approval-"));
    elsewhere = await mkdtemp(join(tmpdir(), "verdikt-approval-out-"));
    approvals = new McpApprovalService(
      new NodeMcpDiskAdapter(),
      new McpApprovalDomainService(),
      {
        check: () => Promise.resolve({ question: null }),
      } as unknown as TrustService,
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(elsewhere, { recursive: true, force: true });
  });

  async function put(path: string, content: string | Uint8Array) {
    const full = join(root, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }

  function serverOf(command: string, args: string[] = []): LocalMcpServer {
    return {
      kind: "local",
      name: "issues",
      origin: "project",
      root,
      file: ".verdikt/mcp.yaml",
      command,
      args,
      secrets: [],
    };
  }

  async function textOf(command: string, args: string[] = []) {
    const { content } = await approvals.approvalOf(serverOf(command, args), {
      checkout: root,
      worktree: root,
    });
    return content;
  }

  it.each([
    { reason: "over 256 KiB", before: BUNDLE, after: `${BUNDLE}y` },
    {
      reason: "not UTF-8 text",
      before: new Uint8Array([0xff, 0xfe, 1]),
      after: new Uint8Array([0xff, 0xfe, 2]),
    },
  ])(
    "changes with the content of a file that is $reason, without showing it",
    async ({ reason, before, after }) => {
      await put("bin/server", before);
      const first = await textOf("./bin/server");
      await put("bin/server", after);
      const second = await textOf("./bin/server");

      expect(first).toContain(`bin/server, ${reason}, sha256 `);
      expect(first).not.toContain("xxxx");
      expect(second).not.toBe(first);
    },
  );

  it("changes with the target of a link, and with the content of that target", async () => {
    await put("dist/one.js", "one\n");
    await put("dist/two.js", "one\n");
    await symlink("dist/one.js", join(root, "server.js"));
    const first = await textOf("node", ["./server.js"]);
    expect(first).toContain(
      "server.js, a symbolic link to dist/one.js, sha256 ",
    );

    await put("dist/one.js", "changed\n");
    const edited = await textOf("node", ["./server.js"]);
    await put("dist/one.js", "one\n");
    await rm(join(root, "server.js"));
    await symlink("dist/two.js", join(root, "server.js"));
    const retargeted = await textOf("node", ["./server.js"]);

    expect(new Set([first, edited, retargeted]).size).toBe(3);
  });

  it("changes with the content of a file under a linked folder, outside the repository included", async () => {
    await writeFile(join(elsewhere, "server.js"), "one\n");
    await symlink(elsewhere, join(root, "tools"));
    const first = await textOf("node", ["./tools/server.js"]);
    await writeFile(join(elsewhere, "server.js"), "two\n");

    expect(first).toContain("tools/server.js, a symbolic link to /");
    await expect(textOf("node", ["./tools/server.js"])).resolves.not.toBe(
      first,
    );
  });

  it("looks past a linked folder for the file an interpreter loads from it", async () => {
    await writeFile(join(elsewhere, "index.js"), "one\n");
    await symlink(elsewhere, join(root, "tools"));

    await expect(textOf("node", ["./tools"])).resolves.toContain(
      "tools/index.js, a symbolic link to /",
    );
  });

  it("never approves a server whose file cannot be read, and names it", async () => {
    await put("server.js", "one\n");
    await chmod(join(root, "server.js"), 0o000);
    const server = serverOf("node", ["./server.js"]);
    const place = { checkout: root, worktree: root };

    await expect(approvals.approvalOf(server, place)).resolves.toMatchObject({
      unreadable: ["server.js"],
    });
    await expect(approvals.approved(server, place)).resolves.toBe(false);
  });

  it.each([
    ["--env-file=./.env", ".env"],
    ["--env-file-if-exists=conf/secrets.txt", "conf/secrets.txt"],
    ["--env-file .env.local", ".env.local"],
    ["--env-file conf/secrets.txt", "conf/secrets.txt"],
    ["./prod.env", "prod.env"],
  ])(
    "names the environment file of %s and neither shows it nor tells it changed",
    async (written, path) => {
      const args = written.split(" ");
      await put(path, "TOKEN=hunter2\n");
      const first = await textOf("node", args);
      await put(path, "TOKEN=hunter3\n");

      expect(first).toContain(`${path}, an environment file`);
      expect(first).not.toContain("hunter2");
      expect(first).not.toContain("sha256");
      await expect(textOf("node", args)).resolves.toBe(first);
    },
  );

  it("does not give away an environment file reached through a link", async () => {
    await put(".env", "TOKEN=hunter2\n");
    await symlink(".env", join(root, "config"));

    const text = await textOf("node", ["./config"]);

    expect(text).toContain("config, an environment file");
    expect(text).not.toContain("sha256");
  });

  it("still follows a command, and a code file linked to one, that carry the name of an environment file", async () => {
    await put("prod.env", "one\n");
    await symlink("prod.env", join(root, "server.js"));

    await expect(textOf("./prod.env")).resolves.toContain(
      "--- prod.env\none\n",
    );
    await expect(textOf("node", ["./server.js"])).resolves.toContain(
      "server.js, a symbolic link to prod.env, sha256 ",
    );
  });

  it("leaves out the data file an option names, and keeps the code one names", async () => {
    await put("mcp.log", "started\n");
    await put("memory.json", "{}\n");
    await put("hook.mjs", "hook();\n");
    await put("bin/server", "#!/bin/sh\n");

    const text = await textOf("node", [
      "--log=./mcp.log",
      "--storage=./memory.json",
      "--import=./hook.mjs",
      "--exec=./bin/server",
    ]);

    expect(text).not.toContain("--- mcp.log");
    expect(text).not.toContain("--- memory.json");
    expect(text).toContain("--- hook.mjs\n");
    expect(text).toContain("--- bin/server\n");
  });
});
