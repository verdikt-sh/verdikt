import { spawnSync } from "node:child_process";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootRealArchives,
  type RealArchiveBed,
} from "@repo/core/test-utils/archive-run-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  scriptTaskId,
  seedFlowRun,
} from "@repo/core/test-utils/script-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const SLUG = "fix-the-login";
const OUTSIDE = "docs/rate-limits.md";

const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: process.env.HOME ?? tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

describe("ArchiveRunService on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function made(input: {
    repoId: string;
    index: number;
    title: string;
  }): Promise<string> {
    await bed.createTask(input);
    let path = "";
    await vi.waitFor(async () => {
      const place = await bed.module
        .get(WorktreeService)
        .placeOf(scriptTaskId(input.index));
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    return path;
  }

  async function start(): Promise<{ root: string; kept: string }> {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-archive-")));
    const root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await writeFile(join(root, "README.md"), "platform\n");
    git(root, "add", "README.md");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    const kept = join(top, "archived-documents");
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: kept,
    });
    return { root, kept };
  }

  it("deletes the worktree with its uncommitted file and its lane worktrees, even one whose folder cannot be deleted, keeps the documents and the branch, and leaves the other task's worktree", async () => {
    const { root, kept } = await start();
    const repoId = await bed.seedRepo(root);
    const archived = await made({ repoId, index: 1, title: "Fix the login" });
    const other = await made({ repoId, index: 2, title: "Add billing" });
    const taskFolder = join(archived, ".verdikt", "tasks", SLUG);
    await mkdir(taskFolder, { recursive: true });
    await writeFile(join(taskFolder, "plan.md"), "# Plan\n");
    await mkdir(join(archived, "docs"));
    await writeFile(join(archived, OUTSIDE), "# Rate limits\n");
    await writeFile(join(archived, "notes.txt"), "uncommitted\n");
    await seedFlowRun(bed.module, {
      runId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
      taskId: TASK,
    });
    const [lane] = await bed.module.get(WorktreeService).addLanes([
      {
        state: [],
        taskId: TASK,
        runId: "0190a3c2-7b1e-7c00-8000-0000000000a1",
        seq: 2,
        name: "try-careful",
        commit: "HEAD",
      },
    ]);
    const lanePath = lane?.place.path ?? "";
    const locked = join(lanePath, "locked");
    await mkdir(locked);
    await writeFile(join(locked, "root-owned.txt"), "docker\n");
    await chmod(locked, 0o555);
    expect(lane?.failure).toBeNull();

    await bed.archive(1);

    const { outcome } = await bed.settled(1);
    await chmod(locked, 0o755);
    expect(outcome).toBe("done");
    const worktrees = git(root, "worktree", "list", "--porcelain");
    expect(worktrees).not.toContain(archived);
    expect(worktrees).not.toContain(lanePath);
    expect(await exists(join(lanePath, "README.md"))).toBe(false);
    expect(worktrees).toContain(other);
    expect(git(root, "branch", "--list")).toContain("ada/fix-the-login");
    expect(await exists(join(archived, "notes.txt"))).toBe(false);
    expect(await exists(archived)).toBe(false);
    expect(await exists(other)).toBe(true);
    expect(await exists(join(kept, TASK))).toBe(true);
    await expect(
      bed.module.get(WorktreeService).keptDocuments(TASK),
    ).resolves.toEqual([
      `.verdikt/tasks/${SLUG}/plan.md`,
      `.verdikt/tasks/${SLUG}/task.md`,
    ]);
  });

  it("brings back the uncommitted files of a restored task as they were, and writes nothing in the branches", async () => {
    const { root } = await start();
    await writeFile(join(root, "old.txt"), "old\n");
    await writeFile(join(root, ".gitignore"), "cache/\n");
    git(root, "add", "old.txt", ".gitignore");
    git(root, "commit", "--quiet", "-m", "second");
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    await writeFile(join(first, "README.md"), "platform\nmodified\n");
    await mkdir(join(first, "src"));
    await writeFile(join(first, "src", "new é.sh"), "#!/bin/sh\n");
    await chmod(join(first, "src", "new é.sh"), 0o755);
    await writeFile(join(first, "staged.txt"), "staged\n");
    git(first, "add", "staged.txt");
    await rm(join(first, "old.txt"));
    await mkdir(join(first, "cache"));
    await writeFile(join(first, "cache", "big"), "ignored\n");
    const branches = git(root, "for-each-ref", "refs/heads");
    const status = (cwd: string) =>
      git(cwd, "add", "--all", "--intent-to-add", ".") +
      git(cwd, "diff", "HEAD", "--binary");
    const before = status(first);

    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    expect(await exists(first)).toBe(false);
    expect(git(root, "for-each-ref", "refs/heads")).toBe(branches);
    expect(git(root, "for-each-ref", "refs/verdikt/archived")).toContain(TASK);

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    const place = await bed.module.get(WorktreeService).placeOf(TASK);
    const back = place?.path ?? "";
    expect(git(back, "status", "--porcelain").split("\n").toSorted()).toEqual([
      "",
      " D old.txt",
      " M README.md",
      "?? src/",
      "?? staged.txt",
    ]);
    expect(status(back)).toBe(before);
    expect(git(root, "for-each-ref", "refs/heads")).toBe(branches);
    expect(git(root, "for-each-ref", "refs/verdikt/archived")).toBe("");
  });

  it("puts the uncommitted files back on top of the commits the branch gained meanwhile", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const first = await made({ repoId, index: 1, title: "Fix the login" });
    await writeFile(join(first, "notes.txt"), "uncommitted\n");
    const branch = git(first, "branch", "--show-current").trim();
    await bed.archive(1);
    expect((await bed.settled(1)).outcome).toBe("done");
    git(root, "checkout", "--quiet", branch);
    await writeFile(join(root, "later.txt"), "later\n");
    git(root, "add", "later.txt");
    git(root, "commit", "--quiet", "-m", "later");
    git(root, "checkout", "--quiet", "main");

    await bed.restore(1);
    expect((await bed.restoreSettled(1)).outcome).toBe("done");

    const place = await bed.module.get(WorktreeService).placeOf(TASK);
    const back = place?.path ?? "";
    expect(git(back, "status", "--porcelain")).toBe("?? notes.txt\n");
    expect(await exists(join(back, "later.txt"))).toBe(true);
  });

  it("keeps what was written since in a worktree still there, on top of the files put back", async () => {
    const { root } = await start();
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await writeFile(join(path, "notes.txt"), "kept\n");
    await writeFile(join(path, "README.md"), "platform\nkept\n");
    await expect(worktrees.keepUncommitted(TASK)).resolves.toBe(true);
    await writeFile(join(path, "later.txt"), "written since\n");
    await writeFile(join(path, "README.md"), "written since\nplatform\nkept\n");

    await expect(worktrees.putBackUncommitted(TASK)).resolves.toBe(true);

    expect(await readFile(join(path, "later.txt"), "utf8")).toBe(
      "written since\n",
    );
    expect(await readFile(join(path, "README.md"), "utf8")).toContain(
      "written since",
    );
    expect(await readFile(join(path, "notes.txt"), "utf8")).toBe("kept\n");
  });

  it("keeps the commit of uncommitted files that conflict with the branch, since git marks nothing in a binary file", async () => {
    const { root } = await start();
    await writeFile(join(root, "logo.bin"), Buffer.from([0, 1, 2]));
    git(root, "add", "logo.bin");
    git(root, "commit", "--quiet", "-m", "logo");
    const repoId = await bed.seedRepo(root);
    const path = await made({ repoId, index: 1, title: "Fix the login" });
    const worktrees = bed.module.get(WorktreeService);
    await writeFile(join(path, "logo.bin"), Buffer.from([0, 9, 9]));
    await expect(worktrees.keepUncommitted(TASK)).resolves.toBe(true);
    await writeFile(join(path, "logo.bin"), Buffer.from([0, 5, 5]));

    await expect(worktrees.putBackUncommitted(TASK)).resolves.toBe(true);

    expect(await readFile(join(path, "logo.bin"))).toEqual(
      Buffer.from([0, 5, 5]),
    );
    const [ref = ""] = git(
      root,
      "for-each-ref",
      "--format=%(refname)",
      `refs/verdikt/conflicted/${TASK}`,
    ).split("\n");
    expect(git(root, "ls-tree", ref, "logo.bin")).toContain("logo.bin");
    expect(git(root, "for-each-ref", "refs/verdikt/archived")).toBe("");
  });
});
