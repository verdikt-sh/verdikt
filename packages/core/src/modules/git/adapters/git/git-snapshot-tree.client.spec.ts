import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LONG_AGO = new Date("2026-01-01T00:00:00Z");

const UPPERCASE = "sed s/a/A/g";

interface Unlike {
  why: string;
  files: Record<string, string>;
  attributes?: string;
  after: () => Promise<void> | void;
  holds: Record<string, string | null>;
}

describe("a snapshot that starts from no option", () => {
  let top: string;
  let root: string;
  let env: Record<string, string>;
  let bed: Awaited<ReturnType<typeof bootRealProcessService>>;
  let adapter: CliGitAdapter;
  let logger: FakeLoggerAdapter;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-tree-")));
    root = join(top, "repo");
    await mkdir(root);
    env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: top,
      GIT_CONFIG_NOSYSTEM: "1",
    };
    bed = await bootRealProcessService();
    logger = new FakeLoggerAdapter();
    adapter = new CliGitAdapter({
      processes: bed.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        agentEnvironment: (extra: Record<string, string>) => ({
          ...env,
          ...extra,
        }),
      },
      logger,
      needsDeveloperTools: false,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.close();
    await rm(top, { recursive: true, force: true });
  });

  function gitWith(
    { at = root, more = {} }: { at?: string; more?: Record<string, string> },
    ...args: string[]
  ): string {
    const ran = spawnSync("git", args, { cwd: at, env: { ...env, ...more } });
    if (ran.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
    }
    return String(ran.stdout);
  }

  const git = (...args: string[]): string => gitWith({}, ...args);

  async function write(path: string, text: string): Promise<void> {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }

  async function settled(): Promise<void> {
    for (const path of git("ls-files", "-z").split("\0").filter(Boolean)) {
      await utimes(join(root, path), LONG_AGO, LONG_AGO);
    }
    git("update-index", "-q", "--refresh");
  }

  async function repository(files: Record<string, string>): Promise<void> {
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    for (const [path, text] of Object.entries(files)) {
      await write(path, text);
    }
    git("add", "--all");
    git("commit", "--quiet", "--allow-empty", "-m", "first");
    await settled();
  }

  function treeReadInFull(parent: string): string {
    const index = join(top, "empty-index");
    const at = { more: { GIT_INDEX_FILE: index } };
    const drivers = spawnSync(
      "git",
      ["config", "--name-only", "--get-regexp", "^filter\\..*\\.clean$"],
      { cwd: root, env },
    );
    const raw = String(drivers.stdout)
      .split("\n")
      .filter(Boolean)
      .flatMap((name) => ["-c", `${name}=`]);
    gitWith(at, "read-tree", parent);
    gitWith(at, ...raw, "-c", "index.sparse=false", "add", "-A");
    return gitWith(at, "write-tree").trim();
  }

  async function snapshotTree(): Promise<string> {
    const parent = git("rev-parse", "HEAD").trim();
    const indexBefore = await indexBytes();
    const commit = await adapter.snapshot({
      git: (await adapter.locate(env.PATH ?? "")) ?? "git",
      root,
      parent,
      message: "snapshot",
    });
    expect(await indexBytes()).toEqual(indexBefore);
    const tree = git("rev-parse", `${commit ?? "none"}^{tree}`).trim();
    expect(tree).toBe(treeReadInFull(parent));
    return tree;
  }

  async function indexBytes(): Promise<Buffer | null> {
    try {
      return await readFile(
        join(root, git("rev-parse", "--git-path", "index").trim()),
      );
    } catch {
      return null;
    }
  }

  function held(tree: string, path: string): string | null {
    const ran = spawnSync("git", ["cat-file", "blob", `${tree}:${path}`], {
      cwd: root,
      env,
    });
    return ran.status === 0 ? String(ran.stdout) : null;
  }

  async function datesKnownToAdd(): Promise<number[]> {
    const known: number[] = [];
    const run = bed.service.run.bind(bed.service);
    const spy = vi.spyOn(bed.service, "run");
    spy.mockImplementation((asked) => {
      if (asked.args.includes("add")) {
        const listed = gitWith(
          { more: { GIT_INDEX_FILE: asked.env.GIT_INDEX_FILE ?? "" } },
          "ls-files",
          "--debug",
        );
        known.push(
          listed.split("\n").filter((line) => /^ {2}mtime: [1-9]/u.test(line))
            .length,
        );
      }
      return run(asked);
    });
    await snapshotTree();
    spy.mockRestore();
    return known;
  }

  it("reads again only the files whose dates moved since the index of the worktree", async () => {
    await repository({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
    await write("a.txt", "edited\n");
    await write("new.txt", "new\n");

    expect(await datesKnownToAdd()).toEqual([2]);
  });

  it("keeps knowing the files that carry text=auto, whose bytes git does not rewrite", async () => {
    await repository({
      ".gitattributes": "* text=auto eol=lf\n*.png -text\n",
      "a.txt": "a\n",
      "b.png": "b\r\n",
    });

    expect(await datesKnownToAdd()).toEqual([3]);
  });

  it("reads again only the files a filter rewrites, among the others", async () => {
    await repository({
      ".gitattributes": "*.big filter=upper\n",
      "a.txt": "a\n",
      "b.big": "a\n",
    });

    expect(await datesKnownToAdd()).toEqual([2]);
  });

  it("reads every file when the name of one to forget cannot be told", async () => {
    await repository({ "a.txt": "a\n", "b\uFFFD.txt": "b\n" });
    git("update-index", "--assume-unchanged", "b\uFFFD.txt");

    expect(await datesKnownToAdd()).toEqual([0]);
  });

  it("knows a file whose name holds a line break", async () => {
    await repository({ "a\nb.txt": "a\n", "c.txt": "c\n" });

    expect(await datesKnownToAdd()).toEqual([2]);
  });

  const unlike: Unlike[] = [
    {
      why: "an edited file marked assume-unchanged",
      files: { "a.txt": "a\n", "b.txt": "b\n" },
      after: async () => {
        git("update-index", "--assume-unchanged", "a.txt");
        await write("a.txt", "edited\n");
      },
      holds: { "a.txt": "edited\n", "b.txt": "b\n" },
    },
    {
      why: "an edited file marked skip-worktree",
      files: { "a.txt": "a\n" },
      after: async () => {
        git("update-index", "--skip-worktree", "a.txt");
        await write("a.txt", "edited\n");
      },
      holds: { "a.txt": "edited\n" },
    },
    {
      why: "a deleted file marked skip-worktree, and one marked both ways",
      files: { "a.txt": "a\n", "b.txt": "b\n" },
      after: async () => {
        git("update-index", "--skip-worktree", "a.txt", "b.txt");
        git("update-index", "--assume-unchanged", "b.txt");
        await rm(join(root, "a.txt"));
        await write("b.txt", "edited\n");
      },
      holds: { "a.txt": null, "b.txt": "edited\n" },
    },
    {
      why: "a sparse checkout, its files outside the cone included",
      files: { "in/a.txt": "a\n", "out/b.txt": "b\n", "out/c.txt": "c\n" },
      after: async () => {
        git("sparse-checkout", "set", "in");
        await write("in/a.txt", "edited\n");
        await write("in/new.txt", "new\n");
        await write("out/c.txt", "edited\n");
      },
      holds: {
        "in/a.txt": "edited\n",
        "in/new.txt": "new\n",
        "out/b.txt": "b\n",
      },
    },
    {
      why: "a sparse checkout kept in a sparse index",
      files: { "in/a.txt": "a\n", "out/deep/b.txt": "b\n" },
      after: async () => {
        git("sparse-checkout", "set", "--cone", "--sparse-index", "in");
        await write("in/a.txt", "edited\n");
      },
      holds: { "in/a.txt": "edited\n", "out/deep/b.txt": "b\n" },
    },
    {
      why: "a new file staged then deleted, and a known one deleted from the index only",
      files: { "a.txt": "a\n", "b.txt": "b\n" },
      after: async () => {
        await write("new.txt", "new\n");
        git("add", "new.txt");
        await rm(join(root, "new.txt"));
        git("rm", "--quiet", "--cached", "a.txt");
      },
      holds: { "a.txt": "a\n", "b.txt": "b\n", "new.txt": null },
    },
    {
      why: "a file staged, then put back as it was",
      files: { "a.txt": "a\n" },
      after: async () => {
        await write("a.txt", "b\n");
        git("add", "a.txt");
        await write("a.txt", "a\n");
      },
      holds: { "a.txt": "a\n" },
    },
    {
      why: "a file git only intends to add",
      files: { "a.txt": "a\n" },
      after: async () => {
        await write("later.txt", "later\n");
        git("add", "--intent-to-add", "later.txt");
      },
      holds: { "later.txt": "later\n" },
    },
    {
      why: "a file that became a folder, a link and a program",
      files: { a: "a\n", "b.txt": "b\n", "c.sh": "c\n" },
      after: async () => {
        await rm(join(root, "a"));
        await write("a/deep.txt", "deep\n");
        await rm(join(root, "b.txt"));
        await symlink("c.sh", join(root, "b.txt"));
        await chmod(join(root, "c.sh"), 0o755);
      },
      holds: { a: null, "a/deep.txt": "deep\n", "b.txt": "c.sh" },
    },
    {
      why: "files still in conflict",
      files: { "a.txt": "a\n" },
      after: async () => {
        git("checkout", "--quiet", "-b", "side");
        await write("a.txt", "side\n");
        git("commit", "--quiet", "-am", "side");
        git("checkout", "--quiet", "main");
        await write("a.txt", "main\n");
        git("commit", "--quiet", "-am", "main");
        spawnSync("git", ["merge", "side"], { cwd: root, env });
        await write("a.txt", "half solved\n");
      },
      holds: { "a.txt": "half solved\n" },
    },
    {
      why: "files a clean filter rewrites, which a snapshot keeps as they are on the disk",
      files: {
        ".gitattributes": "*.big filter=upper\n",
        "same.big": "a\n",
        "edited.big": "a\n",
      },
      after: () => write("edited.big", "aa\n"),
      holds: { "same.big": "a\n", "edited.big": "aa\n" },
    },
    {
      why: "a file committed before git had to convert its line ends",
      files: { "a.txt": "a\r\n", "b.txt": "b\r\n", "c.txt": "c\r\n" },
      attributes: "a.txt text\nb.txt eol=lf\nc.txt text=auto\n",
      after: () => write("other.txt", "other\n"),
      holds: { "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\r\n" },
    },
    {
      why: "a filter taken away since the files were checked out",
      files: { ".gitattributes": "*.big filter=upper\n", "a.big": "a\n" },
      after: () => write(".gitattributes", "\n"),
      holds: { "a.big": "a\n" },
    },
    {
      why: "an edit whose change date the repository ignores",
      files: { "a.txt": "a\n" },
      after: async () => {
        git("config", "core.trustctime", "false");
        git("config", "core.checkStat", "minimal");
        await write("a.txt", "b\n");
        await utimes(join(root, "a.txt"), LONG_AGO, LONG_AGO);
      },
      holds: { "a.txt": "b\n" },
    },
    {
      why: "a worktree whose index file is gone",
      files: { "a.txt": "a\n" },
      after: async () => {
        await write("a.txt", "edited\n");
        await rm(join(root, ".git/index"));
      },
      holds: { "a.txt": "edited\n" },
    },
    {
      why: "a worktree whose index holds a lock",
      files: { "a.txt": "a\n" },
      after: async () => {
        await write("a.txt", "edited\n");
        await writeFile(join(root, ".git/index.lock"), "half an ind");
      },
      holds: { "a.txt": "edited\n" },
    },
    {
      why: "an index split in two, with a cache of the new files",
      files: { "a.txt": "a\n", "deep/b.txt": "b\n" },
      after: async () => {
        git("update-index", "--split-index", "--untracked-cache");
        git("status");
        await write("a.txt", "edited\n");
        await write("deep/new.txt", "new\n");
      },
      holds: { "a.txt": "edited\n", "deep/new.txt": "new\n" },
    },
    {
      why: "a repository nested in the worktree, moved to another commit",
      files: { "a.txt": "a\n" },
      after: async () => {
        const nested = join(root, "nested");
        const at = { at: nested };
        const who = ["-c", "user.name=T", "-c", "user.email=t@t.invalid"];
        const commit = ["commit", "--quiet", "--allow-empty", "-m", "one"];
        await mkdir(nested);
        gitWith(at, "init", "--quiet");
        gitWith(at, ...who, ...commit);
        git("add", "--all");
        git("commit", "--quiet", "-m", "nested");
        gitWith(at, ...who, ...commit);
      },
      holds: { "a.txt": "a\n" },
    },
  ];

  it.each(unlike)(
    "holds what an index read in full holds: $why",
    async ({ files, attributes, after, holds }) => {
      await repository(files);
      git("config", "filter.upper.clean", UPPERCASE);
      if (files[".gitattributes"] !== undefined) {
        git("add", "--renormalize", ".");
        git("commit", "--quiet", "--allow-empty", "-m", "filtered");
        await settled();
      }
      if (attributes !== undefined) {
        await write(".gitattributes", attributes);
        git("add", ".gitattributes");
        git("commit", "--quiet", "-m", "attributes");
      }
      await after();

      const tree = await snapshotTree();

      for (const [path, text] of Object.entries(holds)) {
        expect([path, held(tree, path)]).toEqual([path, text]);
      }
      expect(logger.entries).toEqual([]);
    },
  );

  it("holds the last of two writes of one size made within the second of the index", async () => {
    await repository({ "a.txt": "a\n" });
    for (let round = 0; round < 10; round += 1) {
      const last = `${String(round)}\n`;
      await write("a.txt", "x\n");
      git("add", "a.txt");
      git("commit", "--quiet", "--allow-empty", "-m", "racy");
      await write("a.txt", last);

      expect(held(await snapshotTree(), "a.txt")).toBe(last);
    }
  });

  it.each([
    { date: "the next second", late: 1, marks: [] },
    {
      date: "three seconds later, after a long command",
      late: 3,
      marks: [],
    },
    { date: "an hour later, by a clock that went back", late: 3600, marks: [] },
    {
      date: "the next second, a marked file beside it",
      late: 1,
      marks: ["--assume-unchanged"],
    },
  ])(
    "holds the last of two writes of one second when git dated its index from $date",
    async ({ late, marks }) => {
      await repository({ "a.txt": "a\n", "b.txt": "b\n" });
      git("update-index", ...marks, "b.txt");
      const now = Date.now();
      await sleep(1050 - (now % 1000));
      await write("a.txt", "x\n");
      git("add", "a.txt");
      git("commit", "--quiet", "-m", "first write");
      await write("a.txt", "y\n");
      const dated = Math.floor(now / 1000) + 1 + late;
      await utimes(join(root, ".git/index"), dated, dated);
      await sleep(1100);

      expect(held(await snapshotTree(), "a.txt")).toBe("y\n");
    },
  );

  it("holds what each of two variants played in one worktree did, the second from the start of the first", async () => {
    await repository({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
    git("update-index", "--assume-unchanged", "c.txt");
    const repo = {
      git: (await adapter.locate(env.PATH ?? "")) ?? "git",
      root,
    };
    const head = git("rev-parse", "HEAD").trim();
    const taken = async (parent: string): Promise<string> =>
      (await adapter.snapshot({ ...repo, parent, message: "variant" })) ?? "";
    await write("b.txt", "edited before\n");
    const start = await taken(head);

    await write("a.txt", "1\n");
    await write("c.txt", "1\n");
    await write("new.txt", "1\n");
    git("add", "--all");
    git("commit", "--quiet", "-m", "first variant");
    const first = await taken(start);
    await adapter.resetHead({ ...repo, commit: head });
    await adapter.writeTree({ ...repo, from: first, to: start });
    await write("a.txt", "2\n");
    const second = await taken(start);

    const paths = async (to: string): Promise<string[]> =>
      (await adapter.changesBetween({ ...repo, from: start, to }))?.map(
        ({ path }) => path,
      ) ?? [];
    expect(await paths(first)).toEqual(["a.txt", "c.txt", "new.txt"]);
    expect(await paths(second)).toEqual(["a.txt"]);
    expect(held(second, "a.txt")).toBe("2\n");
    expect(held(second, "b.txt")).toBe("edited before\n");
  });

  it.each([
    ["the copy cannot be listed", ["ls-files", "--debug"]],
    ["the files git rewrites cannot be listed", ["ls-files", "--"]],
    ["git fails on the copy", ["read-tree", "--reset"]],
  ])("reads every file when %s", async (_why, failing) => {
    await repository({ "a.txt": "a\n" });
    await write("a.txt", "edited\n");
    const run = bed.service.run.bind(bed.service);
    const spy = vi.spyOn(bed.service, "run");
    spy.mockImplementation(async (asked) => {
      const ran = await run(asked);
      return failing.every((arg) => asked.args.includes(arg))
        ? { ...ran, exit: { code: 128, signal: null, error: null } }
        : ran;
    });

    expect(held(await snapshotTree(), "a.txt")).toBe("edited\n");
  });

  it("reads every file when the index is not one git can read", async () => {
    await repository({ "a.txt": "a\n" });
    const parent = git("rev-parse", "HEAD").trim();
    await write("a.txt", "edited\n");
    await writeFile(join(root, ".git/index"), "not an index");

    const commit = await adapter.snapshot({
      git: (await adapter.locate(env.PATH ?? "")) ?? "git",
      root,
      parent,
      message: "snapshot",
    });

    expect(held(`${commit ?? "none"}^{tree}`, "a.txt")).toBe("edited\n");
  });
});
