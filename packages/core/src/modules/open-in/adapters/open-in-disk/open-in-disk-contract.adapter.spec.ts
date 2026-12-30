import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import {
  IN_MEMORY_OPEN_IN_HOME,
  InMemoryOpenInDiskAdapter,
} from "@repo/core/modules/open-in/adapters/open-in-disk/in-memory-open-in-disk.adapter";
import { NodeOpenInDiskAdapter } from "@repo/core/modules/open-in/adapters/open-in-disk/node-open-in-disk.adapter";
import type { OpenInDiskPort } from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: OpenInDiskPort;
  root: string;
  home: string;
  folder: (path: string) => Promise<void>;
  file: (path: string, content?: string) => Promise<void>;
  program: (path: string) => Promise<void>;
  link: (path: string, target: string) => Promise<void>;
  close: () => Promise<void>;
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-open-in-disk-")),
  );
  return {
    port: new NodeOpenInDiskAdapter(),
    root,
    home: homedir(),
    folder: async (path) => {
      await mkdir(path, { recursive: true });
    },
    file: (path, content = "text\n") => writeFile(path, content),
    program: async (path) => {
      await writeFile(path, "text\n");
      await chmod(path, 0o755);
    },
    link: (path, target) => symlink(target, path),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const port = new InMemoryOpenInDiskAdapter();
  const root = "/fake/root";
  port.addFolder(root);
  return Promise.resolve({
    port,
    root,
    home: IN_MEMORY_OPEN_IN_HOME,
    folder: (path) => {
      port.addFolder(path);
      return Promise.resolve();
    },
    file: (path, content = "text\n") => {
      port.addFile(path, { firstBytes: content });
      return Promise.resolve();
    },
    program: (path) => {
      port.addFile(path, { firstBytes: "text\n", isExecutable: true });
      return Promise.resolve();
    },
    link: (path, target) => {
      port.addLink(path, target);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeOpenInDiskAdapter", realDisk],
  ["InMemoryOpenInDiskAdapter", memoryDisk],
])("%s keeps the open-in disk port's contract", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("resolves a folder", async () => {
    const path = join(disk.root, "worktree");
    await disk.folder(path);

    await expect(disk.port.resolve(path)).resolves.toEqual({
      real: path,
      kind: "directory",
    });
  });

  it("resolves a file", async () => {
    const path = join(disk.root, "notes.md");
    await disk.file(path);

    await expect(disk.port.resolve(path)).resolves.toEqual({
      real: path,
      kind: "file",
    });
  });

  it("answers null for a path that does not exist", async () => {
    await expect(
      disk.port.resolve(join(disk.root, "missing.md")),
    ).resolves.toBeNull();
  });

  it("follows a symbolic link to where it leads", async () => {
    const target = join(disk.root, "elsewhere.md");
    const path = join(disk.root, "link.md");
    await disk.file(target);
    await disk.link(path, target);

    await expect(disk.port.resolve(path)).resolves.toEqual({
      real: target,
      kind: "file",
    });
  });

  it("inspects a file: where it leads, its executable bit and its first bytes", async () => {
    const target = join(disk.root, "notes.md");
    const path = join(disk.root, "link.md");
    await disk.file(target);
    await disk.link(path, target);

    await expect(disk.port.inspect(path)).resolves.toEqual({
      real: target,
      kind: "file",
      isExecutable: false,
      firstBytes: "text\n",
    });
  });

  it("inspects a file with an executable bit", async () => {
    const path = join(disk.root, "tool");
    await disk.program(path);

    await expect(disk.port.inspect(path)).resolves.toMatchObject({
      isExecutable: true,
    });
  });

  it("reads no more than the first 16 bytes of a file, and none of an empty one", async () => {
    const long = join(disk.root, "long.txt");
    const empty = join(disk.root, "empty.txt");
    await disk.file(long, "0123456789abcdefghij");
    await disk.file(empty, "");

    await expect(disk.port.inspect(long)).resolves.toMatchObject({
      firstBytes: "0123456789abcdef",
    });
    await expect(disk.port.inspect(empty)).resolves.toMatchObject({
      firstBytes: "",
    });
  });

  it("inspects a folder as neither executable nor holding bytes", async () => {
    const path = join(disk.root, "Tool.app");
    await disk.folder(path);

    await expect(disk.port.inspect(path)).resolves.toEqual({
      real: path,
      kind: "directory",
      isExecutable: false,
      firstBytes: "",
    });
  });

  it("inspects nothing at a path that does not exist", async () => {
    await expect(
      disk.port.inspect(join(disk.root, "missing.md")),
    ).resolves.toBeNull();
  });

  it("shows a path under the home folder from ~, and any other as it is", () => {
    expect(disk.port.shown(join(disk.home, "Verdikt", "fix-login"))).toBe(
      "~/Verdikt/fix-login",
    );
    expect(disk.port.shown(disk.home)).toBe("~");
    expect(disk.port.shown("/opt/elsewhere")).toBe("/opt/elsewhere");
  });
});

describe("NodeOpenInDiskAdapter on a file it may run and not read", () => {
  it("still sees its executable bit", async () => {
    const disk = await realDisk();
    const path = join(disk.root, "tool");
    await disk.program(path);
    await chmod(path, 0o111);

    await expect(disk.port.inspect(path)).resolves.toMatchObject({
      isExecutable: true,
    });

    await disk.close();
  });
});
