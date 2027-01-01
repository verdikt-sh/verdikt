import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { InMemoryWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import type { WorktreeDiskPort } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: WorktreeDiskPort;
  kept: string;
  write: (path: string, content: string) => Promise<void>;
  read: (path: string) => Promise<string | null>;
  close: () => Promise<void>;
}

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const LEAVING = "0190a3c2-7b1e-7c00-8000-00000000000a";
const PLAN = "docs/plan.md";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-leave-")));
  const kept = join(root, "archived-documents");
  return {
    port: new NodeWorktreeDiskAdapter({ keptDocuments: kept }),
    kept,
    write: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
    read: (path) => readFile(path, "utf8").catch(() => null),
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function memoryDisk(): Promise<Disk> {
  const kept = "/fake/disk/archived-documents";
  const port = new InMemoryWorktreeDiskAdapter(kept);
  return Promise.resolve({
    port,
    kept,
    write: (path, content) => {
      port.writeFile({ path, content });
      return Promise.resolve();
    },
    read: (path) => Promise.resolve(port.files.get(path) ?? null),
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["NodeWorktreeDiskAdapter", realDisk],
  ["InMemoryWorktreeDiskAdapter", memoryDisk],
])("the leaving documents of %s", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
    await disk.port.leaving.keepFiles({
      taskId: TASK,
      files: [
        { path: PLAN, content: bytesOf("The plan") },
        { path: "spec.md", content: bytesOf("The spec") },
      ],
    });
  });

  afterEach(async () => {
    await disk.close();
  });

  async function contents(): Promise<string> {
    return (await disk.port.leaving.contentsOf(TASK))?.contents ?? "none";
  }

  function planPath(): string {
    return join(disk.kept, TASK, "files", PLAN);
  }

  it("keeps files the server gave back as an archive would have", async () => {
    await expect(disk.port.keptDocuments(TASK)).resolves.toEqual([
      PLAN,
      "spec.md",
    ]);
    await expect(disk.read(planPath())).resolves.toBe("The plan");
    await expect(disk.port.leaving.held()).resolves.toEqual([
      { taskId: TASK, bytes: 16 },
    ]);
    await expect(
      disk.port.leaving.keepFiles({ taskId: TASK, files: [] }),
    ).resolves.toBe(false);
    await expect(
      disk.port.leaving.keepFiles({
        taskId: `${TASK}-2`,
        files: [{ path: "../out.md", content: bytesOf("out") }],
      }),
    ).resolves.toBe(false);
  });

  it("sets the documents aside, puts them back whole, and drops them", async () => {
    const before = await contents();

    await expect(
      disk.port.leaving.setAside(TASK, {
        leavingId: LEAVING,
        contents: before,
      }),
    ).resolves.toBe("set-aside");
    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();

    await disk.port.leaving.putBack(LEAVING);
    await disk.port.leaving.putBack(LEAVING);
    await expect(contents()).resolves.toBe(before);

    await disk.port.leaving.setAside(TASK, {
      leavingId: LEAVING,
      contents: before,
    });
    await disk.port.leaving.drop(LEAVING);
    await disk.port.leaving.putBack(LEAVING);
    await expect(disk.port.keptDocuments(TASK)).resolves.toBeNull();
  });

  it("leaves what changed since it was read where it is", async () => {
    const before = await contents();
    await disk.write(planPath(), "The plan, rewritten");

    await expect(
      disk.port.leaving.setAside(TASK, {
        leavingId: LEAVING,
        contents: before,
      }),
    ).resolves.toBe("changed");
    await expect(disk.read(planPath())).resolves.toBe("The plan, rewritten");
  });

  it("says nothing of a folder it cannot account for", async () => {
    await disk.write(join(disk.kept, TASK, "files", "stray.md"), "stray");
    await expect(disk.port.leaving.contentsOf(TASK)).resolves.toBeNull();
  });

  it("says nothing of documents an earlier copy lies beside", async () => {
    await disk.write(
      join(disk.kept, `${TASK}.abc.unread`, "manifest.json"),
      "{}",
    );
    await expect(disk.port.leaving.contentsOf(TASK)).resolves.toBeNull();
  });

  it("never puts back over documents kept since", async () => {
    await disk.port.leaving.setAside(TASK, {
      leavingId: LEAVING,
      contents: await contents(),
    });
    await disk.port.leaving.keepFiles({
      taskId: TASK,
      files: [{ path: PLAN, content: bytesOf("Newer") }],
    });

    await disk.port.leaving.putBack(LEAVING);

    await expect(disk.read(planPath())).resolves.toBe("Newer");
  });
});
