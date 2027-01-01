import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import {
  FAKE_GIT,
  FakeGitAdapter,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import type { GitPort } from "@repo/core/modules/git/adapters/git/git.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

interface RemoteOptions {
  head: string | null;
  branches: string[];
  locals?: string[];
}

interface World {
  port: GitPort;
  git: string;
  root: string;
  close: () => Promise<void>;
}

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

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
}

async function onDisk({
  head,
  branches,
  locals = [],
}: RemoteOptions): Promise<World> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-base-")));
  const bed = await bootRealProcessService();
  git(root, "init", "--quiet", "--initial-branch=feature");
  git(root, "commit", "--quiet", "--allow-empty", "-m", "first");
  for (const branch of branches) {
    git(root, "update-ref", `refs/remotes/origin/${branch}`, "HEAD");
  }
  for (const branch of locals) {
    git(root, "branch", branch);
  }
  if (head !== null) {
    git(
      root,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      `refs/remotes/origin/${head}`,
    );
  }
  const port = new CliGitAdapter({
    processes: bed.service,
    shell: {
      whenUsable: () => Promise.resolve(),
      earlyEnvironment: () => null,
      agentEnvironment: (extra) => ({ ...SETUP_ENV, ...extra }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
  return {
    port,
    git: (await port.locate(SETUP_ENV.PATH)) ?? "git",
    root,
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemory({
  head,
  branches,
  locals = [],
}: RemoteOptions): Promise<World> {
  const port = new FakeGitAdapter();
  const root = "/fake/repo";
  port.addRepository({
    root,
    current: "feature",
    branches: ["feature", ...locals],
    originHead: head === null ? null : `origin/${head}`,
    remotes: { origin: branches },
  });
  return Promise.resolve({
    port,
    git: FAKE_GIT,
    root,
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "CliGitAdapter", create: onDisk },
  { name: "FakeGitAdapter", create: inMemory },
])("$name finds the base ref of the remote", ({ create }) => {
  let world: World;

  afterEach(async () => {
    await world.close();
  });

  it.each([
    { why: "main", head: null, branches: ["fix", "main", "master"] },
    { why: "master", head: null, branches: ["fix", "master"] },
    { why: "main", head: "gone", branches: ["fix", "main"] },
    { why: "origin/HEAD", head: "fix", branches: ["fix", "main"] },
  ])(
    "takes $why of $branches when origin/HEAD is $head, for the flows it shows and the worktrees it starts",
    async ({ head, branches }) => {
      world = await create({ head, branches });
      const at = { git: world.git, root: world.root };
      const named =
        head === "fix"
          ? "origin/fix"
          : `origin/${["main", "master"].find((name) => branches.includes(name)) ?? ""}`;

      const base = await world.port.baseRef(at);

      expect(base?.name).toBe(named);
      expect(base?.commit).toMatch(/^[0-9a-f]{40}$/u);
      expect(base?.refFile.endsWith(`/.git/refs/remotes/${named}`)).toBe(true);
      await expect(world.port.defaultBase(at)).resolves.toBe(named);
    },
  );

  it.each([{ branches: [] }, { branches: ["fix"] }])(
    "takes none of $branches, and starts from the current branch",
    async ({ branches }) => {
      world = await create({ head: null, branches });
      const at = { git: world.git, root: world.root };

      await expect(world.port.baseRef(at)).resolves.toBeNull();
      await expect(world.port.defaultBase(at)).resolves.toBe("feature");
    },
  );

  it("finds the commit two branches left each other at", async () => {
    world = await create({ head: null, branches: ["main"] });
    const at = { git: world.git, root: world.root };
    const base = (await world.port.baseRef(at))?.commit ?? "";

    await expect(
      world.port.mergeBase({ ...at, from: base, to: base }),
    ).resolves.toBe(base);
  });

  it("says where the refs of the remote are kept", async () => {
    world = await create({ head: null, branches: [] });

    await expect(
      world.port.remoteRefsFolder({ git: world.git, root: world.root }),
    ).resolves.toBe(`${world.root}/.git/refs/remotes/origin`);
  });

  it("lists the branches of the remote and of this device, without origin/HEAD", async () => {
    world = await create({
      head: "main",
      branches: ["main", "feat/one"],
      locals: ["fix/two"],
    });

    const listed = await world.port.branchRefs({
      git: world.git,
      root: world.root,
    });

    expect(
      listed.toSorted((left, right) => left.ref.localeCompare(right.ref)),
    ).toEqual([
      { ref: "refs/heads/feature", name: "feature", place: "local" },
      { ref: "refs/heads/fix/two", name: "fix/two", place: "local" },
      {
        ref: "refs/remotes/origin/feat/one",
        name: "origin/feat/one",
        place: "remote",
      },
      {
        ref: "refs/remotes/origin/main",
        name: "origin/main",
        place: "remote",
      },
    ]);
  });

  it.each([
    { ref: "refs/remotes/origin/feat/one", name: "origin/feat/one" },
    { ref: "refs/heads/fix/two", name: "fix/two" },
  ])("reads the commit $ref points at", async ({ ref, name }) => {
    world = await create({
      head: null,
      branches: ["feat/one"],
      locals: ["fix/two"],
    });

    const read = await world.port.refAt({
      git: world.git,
      root: world.root,
      ref,
    });

    expect(read).toEqual({
      name,
      commit: expect.stringMatching(/^[0-9a-f]{40}$/u),
      refFile: `${world.root}/.git/${ref}`,
    });
  });

  it("reads no commit of a branch that is gone", async () => {
    world = await create({ head: null, branches: ["main"] });

    await expect(
      world.port.refAt({
        git: world.git,
        root: world.root,
        ref: "refs/remotes/origin/gone",
      }),
    ).resolves.toBeNull();
  });

  it("does not take a repository it cannot read for one without the branch", async () => {
    world = await create({ head: null, branches: ["main"] });

    await expect(
      world.port.refAt({
        git: world.git,
        root: dirname(world.root),
        ref: "refs/heads/main",
      }),
    ).rejects.toThrow("git could not read");
  });
});
