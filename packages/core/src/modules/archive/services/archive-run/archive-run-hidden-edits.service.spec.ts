import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = scriptTaskId(1);
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000a1";
const LONG_AGO = new Date("2020-01-01T00:00:00Z");
const COMMITTED = "origin\n";
const SAME_SIZE = "edited\n";
const EDITED = "edited by the user\n";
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

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr)}`);
  }
  return String(result.stdout);
}

async function write(
  root: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

async function readIn(root: string, path: string): Promise<string | null> {
  try {
    return await readFile(join(root, path), "utf8");
  } catch {
    return null;
  }
}

describe("ArchiveService keeps the edits git was told not to look at, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: RealArchiveBed;
  let top: string;
  let root: string;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-hidden-")));
    root = join(top, "platform");
    git(top, "init", "--quiet", "--initial-branch=main", root);
    git(root, "config", "user.name", "Ada Lovelace");
    await write(root, {
      "app/a.txt": COMMITTED,
      "docs/b.txt": COMMITTED,
      "docs/c.txt": COMMITTED,
    });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootRealArchives({
      processes: processes.service,
      path: SETUP_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
    });
  });

  afterEach(async () => {
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  async function readyWorktree(): Promise<string> {
    const repoId = await bed.seedRepo(root);
    await bed.createTask({ repoId, index: 1, title: "Fix the login" });
    let path = "";
    await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK);
      expect(place).not.toBeNull();
      path = place?.path ?? "";
    });
    return path;
  }

  async function archivedThenRestored(path: string): Promise<void> {
    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    expect(git(root, "worktree", "list", "--porcelain")).not.toContain(path);
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
      path,
    });
  }

  it.each(["--assume-unchanged", "--skip-worktree"])(
    "brings back the edit of a file marked %s",
    async (flag) => {
      const path = await readyWorktree();
      git(path, "update-index", flag, "app/a.txt");
      await write(path, { "app/a.txt": EDITED });

      await archivedThenRestored(path);

      await expect(readIn(path, "app/a.txt")).resolves.toBe(EDITED);
    },
  );

  it("brings back the edit alone of a file outside a sparse checkout", async () => {
    git(root, "sparse-checkout", "set", "app");
    const path = await readyWorktree();
    await write(path, { "docs/b.txt": EDITED });

    await archivedThenRestored(path);

    await expect(readIn(path, "docs/b.txt")).resolves.toBe(EDITED);
    await expect(readIn(path, "docs/c.txt")).resolves.toBeNull();
  });

  it("brings back what was edited and added outside a sparse checkout, and deletes nothing it left out", async () => {
    git(root, "sparse-checkout", "set", "app");
    const path = await readyWorktree();
    await expect(readIn(path, "docs/b.txt")).resolves.toBeNull();
    await write(path, { "docs/b.txt": EDITED, "docs/new.txt": EDITED });

    await archivedThenRestored(path);

    await expect(readIn(path, "docs/b.txt")).resolves.toBe(EDITED);
    await expect(readIn(path, "docs/new.txt")).resolves.toBe(EDITED);
    expect(git(path, "status", "--porcelain")).toBe(
      " M docs/b.txt\n?? docs/new.txt\n",
    );
  });

  it("brings back the edit outside a sparse checkout that expects files there", async () => {
    git(root, "config", "sparse.expectFilesOutsideOfPatterns", "true");
    git(root, "sparse-checkout", "set", "app");
    const path = await readyWorktree();
    await write(path, { "docs/b.txt": EDITED });

    await archivedThenRestored(path);

    await expect(readIn(path, "docs/b.txt")).resolves.toBe(EDITED);
    await expect(readIn(path, "docs/c.txt")).resolves.toBeNull();
  });

  it("brings back the edit of a file a filter of the repository rewrites", async () => {
    git(root, "config", "filter.upper.clean", "tr a-z A-Z");
    git(root, "config", "filter.upper.smudge", "tr A-Z a-z");
    await write(root, {
      ".gitattributes": "*.bin filter=upper\n",
      "a.bin": COMMITTED,
      "b.bin": COMMITTED,
    });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "filtered");
    const path = await readyWorktree();
    await write(path, { "a.bin": EDITED });

    await archivedThenRestored(path);

    await expect(readIn(path, "a.bin")).resolves.toBe(EDITED);
    await expect(readIn(path, "b.bin")).resolves.toBe(COMMITTED);
  });

  it.each([
    ["core.trustctime", "false"],
    ["core.checkStat", "minimal"],
  ])(
    "brings back an edit of the same size and date with %s=%s",
    async (setting, value) => {
      git(root, "config", setting, value);
      const path = await readyWorktree();
      const file = join(path, "app/a.txt");
      await utimes(file, LONG_AGO, LONG_AGO);
      git(path, "update-index", "--refresh");
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 1100);
      await promise;
      await writeFile(file, SAME_SIZE);
      await utimes(file, LONG_AGO, LONG_AGO);
      expect(git(path, "status", "--porcelain")).toBe("");

      await archivedThenRestored(path);

      await expect(readIn(path, "app/a.txt")).resolves.toBe(SAME_SIZE);
    },
  );

  it("brings back the edit a lane worktree holds outside a sparse checkout", async () => {
    git(root, "sparse-checkout", "set", "app");
    await readyWorktree();
    await seedFlowRun(bed.module, { runId: RUN, taskId: TASK });
    const [added] = await bed.module.get(WorktreeService).addLanes([
      {
        taskId: TASK,
        state: [],
        runId: RUN,
        parentSeq: 0,
        seq: 2,
        name: "try-careful",
        commit: "HEAD",
      },
    ]);
    const lane = added?.place.path ?? "";
    await write(lane, { "docs/b.txt": EDITED });

    await bed.archive(1);
    await expect(bed.settled(1)).resolves.toEqual({ outcome: "done" });
    await expect(readIn(lane, "docs/b.txt")).resolves.toBeNull();
    await bed.restore(1);
    await expect(bed.restoreSettled(1)).resolves.toMatchObject({
      outcome: "done",
    });

    await expect(readIn(lane, "docs/b.txt")).resolves.toBe(EDITED);
    await expect(readIn(lane, "docs/c.txt")).resolves.toBeNull();
  });

  it("brings back what was edited and added in a folder a sparse index holds as one entry", async () => {
    git(root, "sparse-checkout", "set", "--cone", "--sparse-index", "app");
    const path = await readyWorktree();
    await write(path, {
      "app/a.txt": EDITED,
      "docs/b.txt": EDITED,
      "docs/new.txt": EDITED,
    });

    await archivedThenRestored(path);

    expect(git(path, "status", "--porcelain")).toBe(
      " M app/a.txt\n M docs/b.txt\n?? docs/new.txt\n",
    );
    await expect(readIn(path, "docs/b.txt")).resolves.toBe(EDITED);
    await expect(readIn(path, "docs/new.txt")).resolves.toBe(EDITED);
    await expect(readIn(path, "docs/c.txt")).resolves.toBeNull();
  });

  it("keeps the worktree when a nested repository holds an edit git was told not to look at", async () => {
    const path = await readyWorktree();
    const nested = join(path, "lib");
    git(top, "init", "--quiet", "--bare", "lib.git");
    git(path, "init", "--quiet", "--initial-branch=main", nested);
    await write(nested, { "a.txt": COMMITTED });
    git(nested, "add", "--all");
    git(nested, "commit", "--quiet", "-m", "lib");
    git(nested, "remote", "add", "origin", join(top, "lib.git"));
    git(nested, "push", "--quiet", "origin", "main");
    git(nested, "update-index", "--assume-unchanged", "a.txt");
    await write(nested, { "a.txt": EDITED });

    await bed.archive(1);

    await expect(bed.settled(1)).resolves.toEqual({ outcome: "failed" });
    await expect(bed.runs.getById(TASK)).resolves.toMatchObject({
      failure: "uncommitted",
    });
    await expect(readIn(nested, "a.txt")).resolves.toBe(EDITED);
  });
});
