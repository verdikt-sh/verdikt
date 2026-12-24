import {
  access,
  constants,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import type { WorktreeDiskPort } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface World {
  disk: WorktreeDiskPort;
  worktree: string;
  link: (path: string, target: string) => Promise<void>;
  close: () => Promise<void>;
}

async function onDisk(): Promise<World> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-bring-")));
  const worktree = join(top, "task");
  await mkdir(worktree);
  return {
    disk: new NodeWorktreeDiskAdapter({ keptDocuments: join(top, "kept") }),
    worktree,
    link: async (path, target) => {
      await symlink(target, join(worktree, path));
    },
    close: () => rm(top, { recursive: true, force: true }),
  };
}

function inMemory(): Promise<World> {
  const disk = new InMemoryWorktreeDiskAdapter();
  const worktree = "/w/task";
  disk.makeFolder(worktree);
  return Promise.resolve({
    disk,
    worktree,
    link: (path, target) => {
      disk.link(join(worktree, path), target);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeWorktreeDiskAdapter", create: onDisk },
  { name: "InMemoryWorktreeDiskAdapter", create: inMemory },
])("$name brings a file into a worktree", ({ create }) => {
  let world: World;

  beforeEach(async () => {
    world = await create();
  });

  afterEach(async () => {
    await world.close();
  });

  async function read(path: string): Promise<string | null> {
    const file = await world.disk.readFile({
      worktree: world.worktree,
      path,
      maxBytes: 100,
      sniffBytes: 0,
    });
    return file === null ? null : new TextDecoder().decode(file.bytes);
  }

  it("makes its folders, then replaces what it holds", async () => {
    const file = { worktree: world.worktree, path: "scripts/ci/tag.sh" };

    await world.disk.bringFile({ ...file, content: "echo a longer one" });
    await world.disk.bringFile({ ...file, content: "echo é" });

    await expect(read(file.path)).resolves.toBe("echo é");
  });

  it("writes nothing through a symbolic link", async () => {
    await world.link("tag.sh", join(world.worktree, "..", "outside.sh"));

    await expect(
      world.disk.bringFile({
        worktree: world.worktree,
        path: "tag.sh",
        content: "echo",
      }),
    ).rejects.toThrow("a script cannot be written there");
  });
});

describe("NodeWorktreeDiskAdapter bringing a script", () => {
  let world: World;

  beforeEach(async () => {
    world = await onDisk();
  });

  afterEach(async () => {
    await world.close();
  });

  it("lets it run, and never writes outside the worktree", async () => {
    const outside = join(world.worktree, "..", "outside");
    await mkdir(outside);
    await writeFile(join(outside, "tag.sh"), "mine");
    await world.link("linked", outside);
    const at = { worktree: world.worktree, content: "echo" };

    await world.disk.bringFile({ ...at, path: "tag.sh" });

    await expect(
      access(join(world.worktree, "tag.sh"), constants.X_OK),
    ).resolves.toBeUndefined();
    for (const path of ["linked/tag.sh", "../outside/tag.sh"]) {
      await expect(world.disk.bringFile({ ...at, path })).rejects.toThrow(
        "a script cannot be written there",
      );
    }
    await expect(readFile(join(outside, "tag.sh"), "utf8")).resolves.toBe(
      "mine",
    );
  });
});
