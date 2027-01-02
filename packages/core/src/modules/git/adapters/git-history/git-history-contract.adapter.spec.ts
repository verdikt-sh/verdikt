import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CliGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/cli-git-history.adapter";
import { FakeGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/fake-git-history.adapter";
import type { GitHistoryPort } from "@repo/core/modules/git/adapters/git-history/git-history.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Commit {
  path: string;
  author: string;
  at: string;
}

interface World {
  port: GitHistoryPort;
  root: string;
  commit: (commit: Commit) => Promise<void>;
  close: () => Promise<void>;
}

const PATH = process.env.PATH ?? "/usr/bin:/bin";

async function onDisk(): Promise<World> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-git-history-")),
  );
  const bed = await bootRealProcessService();
  const git = (args: string[], env: Record<string, string> = {}): void => {
    spawnSync("git", ["-C", root, ...args], {
      env: {
        PATH,
        HOME: root,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
        ...env,
      },
    });
  };
  git(["init", "--quiet", "--initial-branch=main"]);
  return {
    port: new CliGitHistoryAdapter({
      processes: bed.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra: Record<string, string>) => ({
          PATH,
          HOME: root,
          ...extra,
        }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    }),
    root,
    commit: async ({ path, author, at }) => {
      await writeFile(join(root, path), `${author} ${at}`);
      git(["add", "."]);
      git(["commit", "--quiet", "-m", "change"], {
        GIT_AUTHOR_NAME: author,
        GIT_AUTHOR_DATE: at,
      });
    },
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<World> {
  const port = new FakeGitHistoryAdapter();
  const root = "/fake/main";
  return Promise.resolve({
    port,
    root,
    commit: ({ path, author, at }) => {
      port.commit({ root, path, author, at: new Date(at) });
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["CliGitHistoryAdapter", onDisk],
  ["FakeGitHistoryAdapter", inMemory],
])("%s", (_name, open) => {
  let world: World;

  beforeEach(async () => {
    world = await open();
  });

  afterEach(async () => {
    await world.close();
  });

  it("tells who last committed a file, and when", async () => {
    const path = "[a] b.py";
    await world.commit({
      path,
      author: "Ada Lovelace",
      at: "2026-01-02T03:04:05Z",
    });
    await world.commit({
      path,
      author: "Grace Hopper",
      at: "2026-02-02T03:04:05Z",
    });
    await world.commit({
      path: "other.py",
      author: "Ada Lovelace",
      at: "2026-03-02T03:04:05Z",
    });

    await expect(
      world.port.lastCommitOf({
        git: "git",
        root: world.root,
        path,
        commit: "HEAD",
      }),
    ).resolves.toEqual({
      author: "Grace Hopper",
      at: new Date("2026-02-02T03:04:05Z"),
    });
  });

  it("knows nothing of a file no commit holds", async () => {
    await expect(
      world.port.lastCommitOf({
        git: "git",
        root: world.root,
        path: "new.py",
        commit: "HEAD",
      }),
    ).resolves.toBeNull();
  });
});
