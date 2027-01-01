import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CliGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/cli-git-storage.adapter";
import { FakeGitStorageAdapter } from "@repo/core/modules/git/adapters/git-storage/fake-git-storage.adapter";
import type { GitStoragePort } from "@repo/core/modules/git/adapters/git-storage/git-storage.port";
import { GIT_ENV } from "@repo/core/test-utils/checkpoint-testing";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REF = "refs/kept/one/1";

const OTHER_REF = "refs/other/1";

interface World {
  port: GitStoragePort;
  root: string;
  keep: () => void;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trim();
}

function fakeWorld(): World {
  const port = new FakeGitStorageAdapter();
  const root = "/work/repo";
  return {
    port,
    root,
    keep: () => {
      port.refs.set(root, [
        { ref: REF, bytes: 10, files: 0, at: 1 },
        { ref: OTHER_REF, bytes: 10, files: 0, at: 1 },
      ]);
    },
  };
}

describe.each(["cli", "fake"])("GitStoragePort (%s)", (name) => {
  let top: string;
  let processes: RealProcessBed;
  let world: World;

  function cliWorld(): World {
    const root = join(top, "repo");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    return {
      root,
      port: new CliGitStorageAdapter({
        processes: processes.service,
        shell: {
          whenUsable: () => Promise.resolve(),
          agentEnvironment: (extra) => ({ ...GIT_ENV, ...extra }),
        },
        logger: new FakeLoggerAdapter(),
        needsDeveloperTools: false,
      }),
      keep: () => {
        git(root, "commit", "--quiet", "--allow-empty", "-m", "first");
        const tree = git(root, "rev-parse", "HEAD^{tree}");
        for (const ref of [REF, OTHER_REF]) {
          const commit = git(root, "commit-tree", tree, "-m", ref);
          git(root, "update-ref", ref, commit);
        }
      },
    };
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-git-kept-")));
    processes = await bootRealProcessService();
    world = name === "cli" ? cliWorld() : fakeWorld();
  });

  afterEach(async () => {
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("sizes nothing where nothing is kept", async () => {
    const { port, root } = world;

    await expect(
      port.refSizes({ git: "git", root, prefix: "refs/kept/" }),
    ).resolves.toEqual([]);
  });

  it("sizes the refs under a prefix and no other", async () => {
    const { port, root, keep } = world;
    keep();

    const sizes = await port.refSizes({
      git: "git",
      root,
      prefix: "refs/kept/",
    });

    expect(sizes?.map(({ ref }) => ref)).toEqual([REF]);
    expect(sizes?.[0]?.bytes).toBeGreaterThan(0);
    expect(sizes?.[0]?.at).toBeGreaterThan(0);
  });
});
