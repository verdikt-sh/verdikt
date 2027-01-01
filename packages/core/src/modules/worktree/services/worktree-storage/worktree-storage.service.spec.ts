import { spawnSync } from "node:child_process";
import { access, mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as turned } from "node:timers/promises";

import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  bootCheckpoints,
  type CheckpointBed,
  GIT_ENV,
} from "@repo/core/test-utils/checkpoint-testing";
import {
  deviceKindOf,
  pinIn,
  removeFrom,
} from "@repo/core/test-utils/device-storage-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000018";

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: GIT_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout).trimEnd();
}

describe("WorktreeStorageService, on this device's git and disk", () => {
  let open: CheckpointBed;

  beforeEach(async () => {
    open = await bootCheckpoints(TASK_ID, git);
  });

  afterEach(async () => {
    await open.close();
  });

  function kind(name: "ignored-files" | "worktrees" | "archived-documents") {
    return deviceKindOf(open.bed.module, name);
  }

  function removeIgnored(...paths: string[]) {
    return removeFrom(open.bed.module, {
      kind: "ignored-files",
      ids: paths.map((path) => `${TASK_ID}:${path}`),
    });
  }

  it("splits a worktree into what git ignores, by top path, and the rest", async () => {
    await open.write({
      "node_modules/big.js": "x".repeat(400_000),
      "packages/web/node_modules/b.js": "b\n",
      "crates/core/target/debug/core": "built\n",
      "only/two.log": "two\n",
      "dossier été/node_modules/c.js": "c\n",
      ".gitignore": ".env\nnode_modules/\ntarget/\n*.log\n",
      "draft.ts": "not committed\n",
    });

    const ignored = await kind("ignored-files").list();
    const [rest, ...others] = await kind("worktrees").list();

    expect(ignored.map(({ name }) => name).toSorted()).toEqual([
      ".env",
      "crates/core/target",
      "dossier été/node_modules",
      "node_modules",
      "only/two.log",
      "packages/web/node_modules",
    ]);
    expect(ignored.every(({ writtenAt }) => writtenAt !== null)).toBe(true);
    expect(
      ignored.find(({ name }) => name === "node_modules")?.bytes,
    ).toBeGreaterThanOrEqual(400_000);
    expect(others).toEqual([]);
    expect(rest).toMatchObject({ id: TASK_ID, taskId: TASK_ID });
    expect(rest?.bytes).toBeGreaterThan(0);
    expect(rest?.bytes).toBeLessThan(400_000);
    expect(kind("worktrees").remove).toBeNull();
  });

  it("removes the ignored folder it is given, and leaves the rest of the worktree as it was", async () => {
    const status = git(open.root, "status", "--porcelain=v1");

    await expect(removeIgnored("node_modules")).resolves.toMatchObject({
      count: 1,
    });

    await expect(access(join(open.root, "node_modules"))).rejects.toThrow(
      "ENOENT",
    );
    await expect(access(join(open.root, ".env"))).resolves.toBeUndefined();
    expect(git(open.root, "status", "--porcelain=v1")).toBe(status);
  });

  it.each(["ignored-files", "worktrees"] as const)(
    "leaves the ignored files of a worktree kept by a pin of %s",
    async (pinned) => {
      await pinIn(open.bed.module, { kind: pinned, id: TASK_ID });

      await expect(removeIgnored("node_modules")).resolves.toMatchObject({
        count: 0,
      });

      await expect(
        access(join(open.root, "node_modules")),
      ).resolves.toBeUndefined();
    },
  );

  it("never walks a worktree twice at once when a removal comes during a walk, and walks it again after", async () => {
    await open.write({
      ".gitignore": "node_modules/\ndist/\n",
      "node_modules/a.js": "a\n",
      "dist/b.js": "b\n",
    });
    await kind("ignored-files").list();
    const files = open.bed.module.get(DeviceStorageService, { strict: false });
    const walk = files.bytesInside.bind(files);
    const held = Promise.withResolvers<null>();
    let running = 0;
    let most = 0;
    vi.spyOn(files, "bytesInside").mockImplementation(async (input) => {
      running += 1;
      most = Math.max(most, running);
      await held.promise;
      const sizes = await walk(input);
      running -= 1;
      return sizes;
    });

    const before = kind("ignored-files").measure();
    await vi.waitFor(() => {
      expect(running).toBe(1);
    });
    await removeIgnored("node_modules");
    const after = kind("worktrees").measure();
    await turned(20);
    held.resolve(null);
    await after;

    await expect(before).resolves.toMatchObject({ count: 1 });
    expect(most).toBe(1);
  });

  it("does not remove a path git stopped ignoring since the list was read", async () => {
    await kind("ignored-files").list();
    await open.write({ ".gitignore": ".env\n" });

    await expect(removeIgnored("node_modules")).resolves.toMatchObject({
      count: 0,
    });

    await expect(readdir(join(open.root, "node_modules"))).resolves.toEqual([
      "a.js",
    ]);
  });

  it("removes a link and never what it points to outside the worktree", async () => {
    const outside = join(open.top, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "theirs.txt"), "theirs\n");
    await symlink(outside, join(open.root, ".env.linked"));
    await open.write({ ".gitignore": ".env*\nnode_modules/\n" });

    await removeIgnored(".env.linked");

    await expect(access(join(open.root, ".env.linked"))).rejects.toThrow(
      "ENOENT",
    );
    await expect(readdir(outside)).resolves.toEqual(["theirs.txt"]);
  });

  it("lists and removes the documents kept of an archived task, of that task only", async () => {
    const kept = join(open.top, "archived-documents");
    for (const taskId of [TASK_ID, "another-task"]) {
      await mkdir(join(kept, taskId), { recursive: true });
      await writeFile(join(kept, taskId, "plan.md"), "the plan\n");
    }

    const listed = await kind("archived-documents").list();
    expect(listed.map(({ id }) => id).toSorted()).toEqual([
      TASK_ID,
      "another-task",
    ]);

    await removeFrom(open.bed.module, {
      kind: "archived-documents",
      ids: [TASK_ID],
    });
    await expect(readdir(kept)).resolves.toEqual(["another-task"]);
  });
});
