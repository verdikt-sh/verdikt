import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/fake-worktree-files.adapter";
import { RipgrepWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/ripgrep-worktree-files.adapter";
import type { WorktreeFilesPort } from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SLUG = "fix-the-login";
const MAX_FILES = 50_000;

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
  return String(result.stdout).trim();
}

async function write(root: string, files: readonly string[]): Promise<void> {
  for (const file of files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), file);
  }
}

interface FilesUnderTest {
  port: WorktreeFilesPort;
  worktree: (files: readonly string[]) => Promise<string>;
  missing: string;
  close: () => Promise<void>;
}

interface RealFilesUnderTest extends FilesUnderTest {
  repository: string;
  top: string;
}

async function realFiles(): Promise<RealFilesUnderTest> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-files-")));
  const repository = join(top, "platform");
  await mkdir(repository);
  git(repository, "init", "--quiet", "--initial-branch=main");
  git(repository, "commit", "--quiet", "--allow-empty", "-m", "first");
  const bed: RealProcessBed = await bootRealProcessService();
  let count = 0;
  return {
    port: new RipgrepWorktreeFilesAdapter({
      processes: bed.service,
      shell: bed.module.get(ShellEnvironmentService),
      logger: new FakeLoggerAdapter(),
    }),
    repository,
    top,
    missing: join(top, "missing"),
    worktree: async (files) => {
      count += 1;
      const path = join(top, "worktrees", `task-${String(count)}`);
      git(
        repository,
        "worktree",
        "add",
        "--quiet",
        "-b",
        `task-${String(count)}`,
        path,
      );
      await write(path, files);
      return path;
    },
    close: async () => {
      await bed.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

function fakeFiles(): Promise<FilesUnderTest> {
  const port = new FakeWorktreeFilesAdapter();
  let count = 0;
  return Promise.resolve({
    port,
    missing: "/fake/worktrees/missing",
    worktree: (files) => {
      count += 1;
      const path = `/fake/worktrees/task-${String(count)}`;
      port.plant(path, files);
      return Promise.resolve(path);
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  ["RipgrepWorktreeFilesAdapter", realFiles] as const,
  ["FakeWorktreeFilesAdapter", fakeFiles] as const,
])("%s", (_name, create) => {
  let files: FilesUnderTest;

  beforeEach(async () => {
    files = await create();
  });

  afterEach(async () => {
    await files.close();
  });

  it("lists the files of a worktree as sorted paths relative to it, without a task folder", async () => {
    const worktree = await files.worktree([
      "src/b.ts",
      "README.md",
      "src/a.ts",
    ]);

    await expect(
      files.port.list({
        id: TASK_ID,
        worktree,
        slug: SLUG,
        maxFiles: MAX_FILES,
      }),
    ).resolves.toEqual({
      files: ["README.md", "src/a.ts", "src/b.ts"],
      truncated: false,
    });
  });

  it("puts the files of a folder before a file whose name only starts like the folder", async () => {
    const worktree = await files.worktree(["a.ts", "a-c.ts", "a/b.ts", "_z"]);

    await expect(
      files.port.list({
        id: TASK_ID,
        worktree,
        slug: SLUG,
        maxFiles: MAX_FILES,
      }),
    ).resolves.toEqual({
      files: ["_z", "a/b.ts", "a-c.ts", "a.ts"],
      truncated: false,
    });
  });

  it("lists nothing in an empty worktree", async () => {
    const worktree = await files.worktree([]);

    await expect(
      files.port.list({
        id: TASK_ID,
        worktree,
        slug: SLUG,
        maxFiles: MAX_FILES,
      }),
    ).resolves.toEqual({ files: [], truncated: false });
  });

  it("lists a checkout that has no task folder", async () => {
    const worktree = await files.worktree(["b.csv", "a.csv"]);

    await expect(
      files.port.list({
        id: TASK_ID,
        worktree,
        slug: null,
        maxFiles: MAX_FILES,
      }),
    ).resolves.toEqual({ files: ["a.csv", "b.csv"], truncated: false });
  });

  it("keeps the first paths and says so when there are more than it may list", async () => {
    const worktree = await files.worktree(["c.ts", "a.ts", "b.ts"]);

    await expect(
      files.port.list({ id: TASK_ID, worktree, slug: SLUG, maxFiles: 2 }),
    ).resolves.toEqual({ files: ["a.ts", "b.ts"], truncated: true });
  });

  it("lists nothing for a worktree that is not on the disk", async () => {
    await expect(
      files.port.list({
        id: TASK_ID,
        worktree: files.missing,
        slug: SLUG,
        maxFiles: MAX_FILES,
      }),
    ).resolves.toBeNull();
  });
});

describe("RipgrepWorktreeFilesAdapter on a real repository", () => {
  let files: RealFilesUnderTest;

  beforeEach(async () => {
    files = await realFiles();
  });

  afterEach(async () => {
    await files.close();
  });

  function list(worktree: string): ReturnType<WorktreeFilesPort["list"]> {
    return files.port.list({
      id: TASK_ID,
      worktree,
      slug: SLUG,
      maxFiles: MAX_FILES,
    });
  }

  it("lists the task folder git ignores, leaves out what git ignores elsewhere, and no .git", async () => {
    const worktree = await files.worktree([
      "src/a.ts",
      "ignored.log",
      `.verdikt/tasks/${SLUG}/task.md`,
      ".verdikt/tasks/other/plan.md",
    ]);
    await writeFile(join(worktree, ".gitignore"), "ignored.log\n");
    await writeFile(join(worktree, ".verdikt/tasks/.gitignore"), "*\n");

    await expect(list(worktree)).resolves.toEqual({
      files: [".gitignore", `.verdikt/tasks/${SLUG}/task.md`, "src/a.ts"],
      truncated: false,
    });
  });

  it("leaves out a worktree made inside the worktree, and keeps a submodule", async () => {
    const worktree = await files.worktree(["src/a.ts"]);
    git(
      files.repository,
      "worktree",
      "add",
      "--quiet",
      "-b",
      "nested",
      join(worktree, "nested"),
    );
    await write(join(worktree, "nested"), ["inside.ts"]);
    const library = join(files.top, "library");
    await mkdir(library);
    git(library, "init", "--quiet", "--initial-branch=main");
    await write(library, ["lib.ts"]);
    git(library, "add", "lib.ts");
    git(library, "commit", "--quiet", "-m", "lib");
    git(
      worktree,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      "--quiet",
      library,
      "vendor/library",
    );

    await expect(list(worktree)).resolves.toEqual({
      files: [".gitmodules", "src/a.ts", "vendor/library/lib.ts"],
      truncated: false,
    });
  });

  it("keeps a name with a space and a line break whole", async () => {
    const worktree = await files.worktree(["a b.md", "line\nbreak.md"]);

    await expect(list(worktree)).resolves.toEqual({
      files: ["a b.md", "line\nbreak.md"],
      truncated: false,
    });
  });
});
