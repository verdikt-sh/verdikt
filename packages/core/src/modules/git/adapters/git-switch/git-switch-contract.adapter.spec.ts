import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CliGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/cli-git-switch.adapter";
import { FakeGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/fake-git-switch.adapter";
import type {
  GitCheckpoint,
  GitSwitchPort,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import {
  FAKE_GIT,
  FakeGitAdapter,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import type { GitPort } from "@repo/core/modules/git/adapters/git/git.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface World {
  git: string;
  port: GitPort;
  switches: GitSwitchPort;
  main: string;
  worktree: string;
  write: (path: string, text: string) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  close: () => Promise<void>;
}

const LINKED = {
  branch: "login",
  base: "main",
  lockReason: "verdikt",
  create: true,
  force: false,
} as const;

const ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

async function onDisk(): Promise<World> {
  const top = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-switch-contract-")),
  );
  const bed = await bootRealProcessService();
  const options = {
    processes: bed.service,
    shell: {
      whenUsable: () => Promise.resolve(),
      earlyEnvironment: () => null,
      agentEnvironment: (extra: Record<string, string>) => ({
        PATH: ENV.PATH,
        HOME: top,
        ...extra,
      }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  };
  const main = join(top, "main");
  for (const args of [
    ["init", "--quiet", "--initial-branch=main", main],
    ["-C", main, "commit", "--quiet", "--allow-empty", "-m", "first"],
  ]) {
    spawnSync("git", args, { env: ENV });
  }
  const port = new CliGitAdapter(options);
  const git = (await port.locate(ENV.PATH)) ?? "git";
  const worktree = join(top, "login");
  await port.addWorktree({ git, root: main, path: worktree, ...LINKED });
  return {
    git,
    port,
    switches: new CliGitSwitchAdapter(options),
    main,
    worktree,
    write: (path, text) => writeFile(join(worktree, path), text),
    read: (path) => readFile(join(worktree, path), "utf8").catch(() => null),
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

async function inMemory(): Promise<World> {
  const port = new FakeGitAdapter();
  const main = "/fake/main";
  const worktree = "/fake/login";
  port.addRepository({ root: main });
  await port.addWorktree({
    git: FAKE_GIT,
    root: main,
    path: worktree,
    ...LINKED,
  });
  return {
    git: FAKE_GIT,
    port,
    switches: new FakeGitSwitchAdapter(port),
    main,
    worktree,
    write: (path, text) => {
      port.filesOf(worktree).set(path, text);
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.filesOf(worktree).get(path) ?? null),
    close: () => Promise.resolve(),
  };
}

describe.each([
  { name: "CliGitSwitchAdapter", create: onDisk },
  { name: "FakeGitSwitchAdapter", create: inMemory },
])("$name keeps the contract of the git switch port", ({ create }) => {
  let world: World;

  beforeEach(async () => {
    world = await create();
  });

  afterEach(async () => {
    await world.close();
  });

  function repo() {
    return { git: world.git, root: world.worktree };
  }

  async function checkpoint(): Promise<GitCheckpoint> {
    const taken = await world.switches.checkpoint({
      ...repo(),
      message: "verdikt",
      folders: [],
    });
    if (taken === null) throw new Error("no checkpoint");
    return taken;
  }

  it("goes back to a checkpoint on a new branch, with nothing under way nor in the way", async () => {
    await world.write("app.ts", "one\n");
    const before = await checkpoint();
    await world.write("app.ts", "two\n");
    await world.write("new.ts", "new\n");
    const now = await checkpoint();
    const between = { from: now.commit, to: before.commit };

    expect(before.branch).toBe("login");
    await expect(world.switches.operation(repo())).resolves.toBeNull();
    await expect(
      world.switches.obstacle({ ...repo(), ...between }),
    ).resolves.toBeNull();
    const made = { ...repo(), branch: "login-run-2", commit: before.head };
    await expect(world.switches.createBranch(made)).resolves.toBe(true);
    await expect(world.switches.createBranch(made)).resolves.toBe(false);
    await expect(world.port.writeTree({ ...repo(), ...between })).resolves.toBe(
      true,
    );
    await expect(
      world.switches.checkOut({ ...made, index: before.head }),
    ).resolves.toBe(true);

    expect(await world.read("app.ts")).toBe("one\n");
    expect(await world.read("new.ts")).toBeNull();
    expect((await checkpoint()).branch).toBe("login-run-2");
    await expect(
      world.port.branches({ git: world.git, root: world.main }),
    ).resolves.toEqual(["login", "login-run-2", "main"]);
  });

  it("names the tree of a checkpoint after its files: the same while none moves, another once one does", async () => {
    await world.write("app.ts", "one\n");
    const before = await checkpoint();
    const again = await checkpoint();
    await world.write("app.ts", "two\n");
    const changed = await checkpoint();
    await world.write("app.ts", "one\n");

    expect(again.tree).toBe(before.tree);
    expect(changed.tree).not.toBe(before.tree);
    expect((await checkpoint()).tree).toBe(before.tree);
  });

  it("drops a branch it made, unless it moved since", async () => {
    const { head, commit } = await checkpoint();
    const made = { ...repo(), branch: "login-run-2", commit: head };
    await world.switches.createBranch(made);

    await expect(world.switches.dropBranch({ ...made, commit })).resolves.toBe(
      false,
    );
    await expect(world.switches.dropBranch(made)).resolves.toBe(true);
    await expect(
      world.port.branches({ git: world.git, root: world.main }),
    ).resolves.toEqual(["login", "main"]);
  });

  it("reads some paths over a commit as they are now", async () => {
    await world.write("app.ts", "one\n");
    await world.write("other.ts", "one\n");
    const { commit } = await checkpoint();
    await world.write("app.ts", "two\n");
    await world.write("other.ts", "two\n");

    const there = await world.switches.snapshotPaths({
      ...repo(),
      base: commit,
      paths: ["app.ts"],
      message: "as they are",
    });

    const changes = await world.port.changesBetween({
      ...repo(),
      from: commit,
      to: there ?? "",
    });
    expect(changes?.map(({ path }) => path)).toEqual(["app.ts"]);
  });

  it("lists the refs under a prefix with their commit", async () => {
    const { commit, head } = await checkpoint();
    for (const ref of ["refs/verdikt/a/1", "refs/verdikt/ab/1"]) {
      await world.port.setRef({ ...repo(), ref, commit });
    }

    const listed = await world.switches.refsUnder({
      ...repo(),
      prefix: "refs/verdikt/a/",
    });

    expect(listed.map((one) => [one.ref, one.commit, one.parent])).toEqual([
      ["refs/verdikt/a/1", commit, head],
    ]);
  });
});
