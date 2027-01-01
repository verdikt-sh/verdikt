import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CliGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/cli-git-storage.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trim();
}

function noise(bytes: number): string {
  return randomBytes(bytes).toString("base64");
}

describe("CliGitStorageAdapter", () => {
  let top: string;
  let root: string;
  let processes: RealProcessBed;
  let port: CliGitStorageAdapter;

  async function write(files: Record<string, string>): Promise<void> {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  }

  function commitUnder(ref: string, message: string): void {
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", message);
    git(root, "update-ref", ref, "HEAD");
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-git-storage-")));
    root = join(top, "repo");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    await write({
      ".gitignore": "node_modules/\ntarget/\n.env*\n*.log\n",
      "app.ts": "app\n",
      "logs/kept.txt": "kept\n",
    });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    port = new CliGitStorageAdapter({
      processes: processes.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        agentEnvironment: (extra) => ({ ...SETUP_ENV, ...extra }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    });
  });

  afterEach(async () => {
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("says it cannot tell in a folder git does not know, never that nothing is kept", async () => {
    await expect(
      port.refSizes({ git: "git", root: top, prefix: "refs/kept/" }),
    ).resolves.toBeNull();
  });

  it("sizes what each ref keeps alone, and counts what two refs share once, in the newest", async () => {
    git(root, "switch", "--quiet", "--detach");
    await write({ "big.txt": noise(60_000) });
    commitUnder("refs/kept/one/1", "one");
    await write({ "small.txt": noise(10_000) });
    commitUnder("refs/kept/one/2", "two");
    git(root, "switch", "--quiet", "--detach", "main");
    await write({ "other.txt": noise(30_000) });
    commitUnder("refs/kept/other/1", "three");
    git(root, "update-ref", "refs/kept/same/1", "main");
    git(root, "switch", "--quiet", "main");

    const sizes = new Map(
      (await port.refSizes({ git: "git", root, prefix: "refs/kept/" }))?.map(
        ({ ref, ...size }) => [ref, size],
      ),
    );

    expect(sizes.get("refs/kept/one/1")?.files).toBe(0);
    expect(sizes.get("refs/kept/one/2")?.files).toBe(2);
    expect(sizes.get("refs/kept/other/1")?.files).toBe(1);
    expect(sizes.get("refs/kept/same/1")).toEqual({
      bytes: 0,
      files: 0,
      at: expect.any(Number),
    });
    const first = sizes.get("refs/kept/one/1")?.bytes ?? 0;
    const second = sizes.get("refs/kept/one/2")?.bytes ?? 0;
    expect(first).toBeLessThan(2000);
    expect(second).toBeGreaterThan(65_000);
    expect(second).toBeLessThan(80_000);
  });

  it("fails rather than answer from a git that was stopped, so no wrong size is kept", async () => {
    const run = processes.service.run.bind(processes.service);
    vi.spyOn(processes.service, "run").mockImplementation(async (input) => ({
      ...(await run(input)),
      timedOut: true,
    }));

    await expect(
      port.refSizes({ git: "git", root, prefix: "refs/kept/" }),
    ).rejects.toThrow("no whole answer");
  });

  it("sizes nothing where no ref is kept", async () => {
    await expect(
      port.refSizes({ git: "git", root, prefix: "refs/kept/" }),
    ).resolves.toEqual([]);
  });
});
