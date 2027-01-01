import {
  access,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { IgnoredFilesDiskPort } from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";
import { InMemoryIgnoredFilesDiskAdapter } from "@repo/core/modules/worktree/adapters/ignored-files-disk/in-memory-ignored-files-disk.adapter";
import { NodeIgnoredFilesDiskAdapter } from "@repo/core/modules/worktree/adapters/ignored-files-disk/node-ignored-files-disk.adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Disk {
  port: IgnoredFilesDiskPort;
  worktree: string;
  write: (path: string, bytes: number) => Promise<void>;
  has: (path: string) => Promise<boolean>;
  close: () => Promise<void>;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function nodeDisk(): Promise<Disk> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-ignored-")));
  const worktree = join(top, "swift-otter");
  await mkdir(worktree);
  return {
    port: new NodeIgnoredFilesDiskAdapter({ warn: vi.fn() }),
    worktree,
    write: async (path, bytes) => {
      await mkdir(dirname(join(worktree, path)), { recursive: true });
      await writeFile(join(worktree, path), "x".repeat(bytes));
    },
    has: (path) => exists(join(worktree, path)),
    close: () => rm(top, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryIgnoredFilesDiskAdapter();
  const worktree = "/worktrees/platform/swift-otter";
  return Promise.resolve({
    port,
    worktree,
    write: (path, bytes) => {
      port.write({ worktree, path, bytes });
      return Promise.resolve();
    },
    has: (path) => Promise.resolve(port.has({ worktree, path })),
    close: () => Promise.resolve(),
  });
}

function named(name: string): (path: string) => boolean {
  return (path) => path.split("/").includes(name);
}

describe.each([
  { kind: "node", make: nodeDisk },
  { kind: "in memory", make: memoryDisk },
])("the disk of the files git ignores, $kind", ({ make }) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await make();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("finds what matches inside what git ignores, the topmost with its whole size", async () => {
    await disk.write("node_modules/a/index.js", 3);
    await disk.write("node_modules/a/node_modules/b.js", 4);
    await disk.write("build/dist/out.js", 5);
    await disk.write("build/log.txt", 6);
    const { worktree } = disk;
    const ignored = ["node_modules/", "build/"];

    await expect(
      disk.port.find({ worktree, ignored, matches: named("node_modules") }),
    ).resolves.toEqual({
      files: [{ path: "node_modules", bytes: 7 }],
      held: [],
    });
    await expect(
      disk.port.find({ worktree, ignored, matches: named("dist") }),
    ).resolves.toEqual({ files: [{ path: "build/dist", bytes: 5 }], held: [] });
  });

  it("holds back what has a repository or a task folder inside", async () => {
    await disk.write("refs/clone/.git/HEAD", 3);
    await disk.write("refs/clone/file.txt", 3);
    const { worktree } = disk;

    await expect(
      disk.port.find({
        worktree,
        ignored: ["refs/", ".verdikt/"],
        matches: () => true,
      }),
    ).resolves.toEqual({ files: [], held: ["refs"] });
  });

  it("sets a folder aside, puts it back whole or deletes it with its size", async () => {
    await disk.write("cache/one.bin", 3);
    await disk.write("cache/deep/two.bin", 4);
    const at = { worktree: disk.worktree, path: "cache" };

    const first = await disk.port.setAside(at);
    expect(first).not.toBeNull();
    expect(await disk.has("cache")).toBe(false);
    if (first !== null) {
      await disk.port.putBack(first);
    }
    expect(await disk.has("cache/deep/two.bin")).toBe(true);

    const second = await disk.port.setAside(at);
    expect(second && (await disk.port.discard(second))).toBe(7);
    expect(await disk.has("cache")).toBe(false);
  });

  it("sets nothing aside where nothing is, and knows no size there", async () => {
    const at = { worktree: disk.worktree, path: "gone/file.txt" };

    await expect(disk.port.setAside(at)).resolves.toBeNull();
    const paths = [at.path, "never.txt"];
    const { worktree } = disk;
    await expect(disk.port.sizesOf({ worktree, paths })).resolves.toEqual([]);
    await disk.write("gone/file.txt", 9);
    await expect(disk.port.sizesOf({ worktree, paths })).resolves.toEqual([
      { path: at.path, bytes: 9 },
    ]);
  });

  it("holds back a bare repository, by what it holds", async () => {
    for (const name of ["HEAD", "objects/pack", "refs/main", "config"]) {
      await disk.write(`vendor/tool/${name}`, 3);
    }
    const { worktree } = disk;

    await expect(
      disk.port.find({
        worktree,
        ignored: ["vendor/"],
        matches: named("vendor"),
      }),
    ).resolves.toEqual({ files: [], held: ["vendor"] });
  });

  it("never puts a file back over one made again there", async () => {
    await disk.write("cache/one.bin", 3);
    const at = { worktree: disk.worktree, path: "cache/one.bin" };
    const aside = await disk.port.setAside(at);
    await disk.write("cache/one.bin", 8);
    if (aside !== null) {
      await disk.port.putBack(aside);
    }

    await expect(
      disk.port.sizesOf({ worktree: disk.worktree, paths: [at.path] }),
    ).resolves.toEqual([{ path: at.path, bytes: 8 }]);
  });

  it("puts back what a stopped app left aside, once old enough, and only in that folder", async () => {
    await disk.write("cache/one.bin", 3);
    const { worktree } = disk;
    await disk.port.setAside({ worktree, path: "cache" });
    const later = new Date(Date.now() + 60_000);

    await disk.port.clearLeftAside({
      folder: dirname(worktree),
      before: new Date(0),
    });
    await disk.port.clearLeftAside({
      folder: join(dirname(worktree), "other"),
      before: later,
    });
    expect(await disk.has("cache")).toBe(false);
    await disk.port.clearLeftAside({
      folder: dirname(worktree),
      before: later,
    });
    expect(await disk.has("cache/one.bin")).toBe(true);
  });
});

describe("NodeIgnoredFilesDiskAdapter", () => {
  let disk: Disk;
  let top: string;

  beforeEach(async () => {
    disk = await nodeDisk();
    top = dirname(disk.worktree);
  });

  afterEach(async () => {
    await disk.close();
  });

  it.each([
    "",
    ".",
    "..",
    "../outside",
    "a/../../outside",
    ".git",
    ".GIT/config",
    "a/.verdikt/b",
  ])("never reaches %j", async (path) => {
    await writeFile(join(top, "outside"), "mine");
    await disk.write(".git", 3);
    await disk.write("a/.verdikt/b", 3);

    await expect(
      disk.port.setAside({ worktree: disk.worktree, path }),
    ).resolves.toBeNull();
    expect(await readFile(join(top, "outside"), "utf8")).toBe("mine");
    expect(await disk.has("a/.verdikt/b")).toBe(true);
  });

  it("removes a link as a link, and never goes through one", async () => {
    await mkdir(join(top, "outside"));
    await writeFile(join(top, "outside", "mine.txt"), "mine");
    await symlink(join(top, "outside"), join(disk.worktree, "linked"));
    await disk.write("cache/file.txt", 2);
    await symlink(join(top, "outside"), join(disk.worktree, "cache", "link"));
    const { worktree } = disk;

    await expect(
      disk.port.setAside({ worktree, path: "linked/mine.txt" }),
    ).resolves.toBeNull();
    for (const path of ["linked", "cache"]) {
      const aside = await disk.port.setAside({ worktree, path });
      expect(aside && (await disk.port.discard(aside))).not.toBeNull();
      expect(await disk.has(path)).toBe(false);
    }
    expect(await readFile(join(top, "outside", "mine.txt"), "utf8")).toBe(
      "mine",
    );
  });

  it("puts back a folder that turns out to hold a repository", async () => {
    await disk.write("cache/file.txt", 2);
    const at = { worktree: disk.worktree, path: "cache" };
    const aside = await disk.port.setAside(at);
    if (aside === null) {
      throw new Error("nothing was set aside");
    }
    await mkdir(join(aside.aside, ".git"));

    await expect(disk.port.discard(aside)).resolves.toBeNull();
    expect(await disk.has("cache/file.txt")).toBe(true);
  });

  it("never writes over what was made again at the same place", async () => {
    await disk.write("cache/old.txt", 2);
    const aside = await disk.port.setAside({
      worktree: disk.worktree,
      path: "cache",
    });
    await disk.write("cache/new.txt", 5);

    expect(aside && (await disk.port.discard(aside))).toBe(2);
    expect(await disk.has("cache/new.txt")).toBe(true);
  });

  it("removes a folder its owner may not write to", async () => {
    await disk.write("store/pkg/file.txt", 2);
    await chmod(join(disk.worktree, "store", "pkg"), 0o555);
    const aside = await disk.port.setAside({
      worktree: disk.worktree,
      path: "store",
    });

    expect(aside && (await disk.port.discard(aside))).toBe(2);
    await expect(access(join(disk.worktree, "store"))).rejects.toThrow(
      "ENOENT",
    );
    expect(await readdir(top)).toEqual(["swift-otter"]);
  });

  it("ends the deletion a stopped app began, and touches no other folder", async () => {
    for (const name of [".verdikt-removed-1", "mine", "swift-otter"]) {
      await mkdir(join(top, name, "deep"), { recursive: true });
      await writeFile(join(top, name, "deep", "file.txt"), "text");
    }
    await chmod(join(top, ".verdikt-removed-1", "deep"), 0o555);

    await disk.port.clearLeftAside({
      folder: top,
      before: new Date(Date.now() + 60_000),
    });
    expect((await readdir(top)).toSorted()).toEqual(["mine", "swift-otter"]);
  });

  it("keeps a file set aside whose place is taken or gone, for the user to find", async () => {
    await disk.write("cache/one.bin", 3);
    await disk.write("gone/two.bin", 3);
    const { worktree } = disk;
    await disk.port.setAside({ worktree, path: "cache" });
    await disk.port.setAside({ worktree, path: "gone/two.bin" });
    await disk.write("cache", 1);
    await rm(join(worktree, "gone"), { recursive: true });

    await disk.port.clearLeftAside({
      folder: top,
      before: new Date(Date.now() + 60_000),
    });

    expect(
      (await readdir(top)).filter((name) => name.startsWith(".verdikt-aside-")),
    ).toHaveLength(2);
  });
});
