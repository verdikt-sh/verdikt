import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  IN_MEMORY_TOOLS_HOME,
  InMemoryToolDiskAdapter,
} from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { NodeToolDiskAdapter } from "@repo/core/modules/tool/adapters/tool-disk/node-tool-disk.adapter";
import type { ToolDiskPort } from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: ToolDiskPort;
  folder: string;
  home: string;
  write: (path: string, content: string) => Promise<void>;
  linkOutside: (path: string) => Promise<void>;
  close: () => Promise<void>;
}

const everything = () => true;
const nothing = () => false;

async function realDisk(): Promise<Disk> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-tools-")));
  const folder = join(top, "tools");
  const outside = join(top, "outside.py");
  await writeFile(outside, "print('outside')\n");
  const placed = async (path: string): Promise<string> => {
    const at = join(folder, path);
    await mkdir(dirname(at), { recursive: true });
    return at;
  };
  return {
    port: new NodeToolDiskAdapter(new FakeLoggerAdapter()),
    folder,
    home: homedir(),
    write: async (path, content) => {
      await writeFile(await placed(path), content);
    },
    linkOutside: async (path) => {
      await symlink(outside, await placed(path));
    },
    close: () => rm(top, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryToolDiskAdapter();
  const folder = "/fake/tools";
  return Promise.resolve({
    port,
    folder,
    home: IN_MEMORY_TOOLS_HOME,
    write: (path, content) => {
      port.put(join(folder, path), content);
      return Promise.resolve();
    },
    linkOutside: (path) => {
      port.linkOutside(join(folder, path));
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeToolDiskAdapter", realDisk],
  ["InMemoryToolDiskAdapter", memoryDisk],
])("%s", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  async function paths(keep: (path: string) => boolean = everything) {
    const entries = await disk.port.scan({
      folder: disk.folder,
      keep,
      isClosed: nothing,
    });
    return entries.map(({ path }) => path).toSorted();
  }

  it("knows the home folder of the user", () => {
    expect(disk.port.home()).toBe(disk.home);
  });

  it("finds nothing in a folder that is not there", async () => {
    await expect(paths()).resolves.toEqual([]);
  });

  it("lists the files at any depth, without what it is told to leave", async () => {
    await disk.write("a.py", "");
    await disk.write("b/c/d.py", "");
    await disk.write("node_modules/e.js", "");

    await expect(
      paths((path) => !path.startsWith("node_modules")),
    ).resolves.toEqual(["a.py", "b/c/d.py"]);
  });

  it("lists a closed folder by its name alone, with a version its content does not change", async () => {
    const scan = () =>
      disk.port.scan({
        folder: disk.folder,
        keep: everything,
        isClosed: (path) => path.endsWith("node_modules"),
      });
    await disk.write("b/node_modules/e/index.js", "one");
    await disk.write("node_modules", "a file, not a folder");
    const before = await scan();
    await disk.write("b/node_modules/f/index.js", "two");

    expect(before).toMatchObject([
      { path: "b/node_modules", real: "b/node_modules", isOutside: false },
    ]);
    await expect(scan()).resolves.toEqual(before);
  });

  it("gives a file another version once it is written again", async () => {
    await disk.write("a.py", "one");
    const [before] = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });
    const [same] = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });
    await disk.write("a.py", "two");
    const [after] = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });

    expect(same?.version).toBe(before?.version);
    expect(after?.version).not.toBe(before?.version);
    expect(before?.modifiedAt.getTime()).toBeGreaterThan(0);
  });

  it("marks a link that leaves the folder", async () => {
    await disk.write("a.py", "");
    await disk.linkOutside("b.py");

    const entries = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });

    expect(
      Object.fromEntries(
        entries.map(({ path, isOutside }) => [path, isOutside]),
      ),
    ).toEqual({ "a.py": false, "b.py": true });
  });

  it("reads text up to 256 KiB, and only what starts as a script when it is unsure", async () => {
    const largest = "a".repeat(SCRIPT_MAX_BYTES);
    const binary =
      "59b271ae1bbcb1d31d41929817f4b16fb439eb4f31520b5ad1d5ce98920a7138";
    await disk.write("a.py", "print('é')\n");
    await disk.write("largest.py", largest);
    await disk.write("too-big.py", `${largest}a`);
    await disk.write("binary.py", "a\0b");
    await disk.write("run", "#!/bin/sh\n");
    await disk.write("README.md", "# Tools\n");
    await disk.write("_data.bin", "a\0b");

    const read = await disk.port.read({
      folder: disk.folder,
      files: [
        { path: "a.py", as: "script" },
        { path: "largest.py", as: "script" },
        { path: "too-big.py", as: "script" },
        { path: "binary.py", as: "script" },
        { path: "gone.py", as: "script" },
        { path: "run", as: "maybe-script" },
        { path: "README.md", as: "maybe-script" },
        { path: "_data.bin", as: "helper" },
      ],
    });

    expect(Object.fromEntries(read)).toEqual({
      "a.py": { kind: "text", content: "print('é')\n" },
      "largest.py": { kind: "text", content: largest },
      "too-big.py": {
        kind: "hidden",
        why: "too-big",
        sha256: createHash("sha256").update(`${largest}a`).digest("hex"),
      },
      "binary.py": { kind: "hidden", why: "not-text", sha256: binary },
      "gone.py": { kind: "hidden", why: "unreadable", sha256: null },
      run: { kind: "text", content: "#!/bin/sh\n" },
      "_data.bin": {
        kind: "hidden",
        why: "not-text",
        sha256: binary,
      },
    });
  });

  it("deletes a file, and says when it could not", async () => {
    await disk.write("b/a.py", "");
    const file = { folder: disk.folder, path: "b/a.py" };

    await expect(disk.port.remove(file)).resolves.toBe("removed");
    await expect(paths()).resolves.toEqual([]);
    await expect(disk.port.remove(file)).resolves.toBe("failed");
  });
});

describe("NodeToolDiskAdapter, with links that stay inside", () => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await realDisk();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("follows them, and stops where a folder links to one above", async () => {
    await disk.write("videos/search.py", "print(1)\n");
    await symlink(join(disk.folder, "videos"), join(disk.folder, "clips"));
    await symlink(disk.folder, join(disk.folder, "videos/loop"));
    await symlink(
      join(disk.folder, "videos/search.py"),
      join(disk.folder, "find.py"),
    );
    await symlink(join(disk.folder, "gone.py"), join(disk.folder, "broken.py"));

    const entries = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });

    expect(
      Object.fromEntries(entries.map(({ path, real }) => [path, real])),
    ).toEqual({
      "clips/search.py": "videos/search.py",
      "find.py": "videos/search.py",
      "videos/search.py": "videos/search.py",
    });
  });

  it("leaves a file reached through a linked folder where it is, and deletes it from its own folder", async () => {
    await disk.write("videos/search.py", "print(1)\n");
    await symlink(join(disk.folder, "videos"), join(disk.folder, "clips"));

    await expect(
      disk.port.remove({ folder: disk.folder, path: "clips/search.py" }),
    ).resolves.toBe("linked");
    const scan = () =>
      disk.port.scan({
        folder: disk.folder,
        keep: everything,
        isClosed: nothing,
      });
    await expect(scan()).resolves.toHaveLength(2);

    await expect(
      disk.port.remove({ folder: disk.folder, path: "videos/search.py" }),
    ).resolves.toBe("removed");
    await expect(scan()).resolves.toEqual([]);
  });

  it("deletes a file of a tools folder that is itself a link", async () => {
    await disk.write("search.py", "print(1)\n");
    const linked = join(dirname(disk.folder), "linked");
    await symlink(disk.folder, linked);

    await expect(
      disk.port.remove({ folder: linked, path: "search.py" }),
    ).resolves.toBe("removed");
  });

  it("deletes the link, not the file it leads to", async () => {
    await disk.write("a.py", "print(1)\n");
    await symlink(join(disk.folder, "a.py"), join(disk.folder, "b.py"));

    await disk.port.remove({ folder: disk.folder, path: "b.py" });

    const entries = await disk.port.scan({
      folder: disk.folder,
      keep: everything,
      isClosed: nothing,
    });
    expect(entries.map(({ path }) => path)).toEqual(["a.py"]);
  });
});
