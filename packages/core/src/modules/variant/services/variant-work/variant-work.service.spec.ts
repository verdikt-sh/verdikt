import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { GitService } from "@repo/core/modules/git/git.service";
import {
  type StepWork,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import {
  CAREFUL,
  realVariantDisk,
  VARIANT_TASK_ID as TASK_ID,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};
const MANY = 40;

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
  return String(ran.stdout).trim();
}

function many(text: string): Record<string, string> {
  return Object.fromEntries(
    Array.from({ length: MANY }, (_, at) => [
      `src/${String(at).padStart(2, "0")}.ts`,
      `${text} ${String(at)}\n`,
    ]),
  );
}

describe("VariantWorkService, on this device's git and disk", () => {
  let processes: RealProcessBed;
  let bed: TaskCreationBed;
  let top: string;
  let root: string;
  let files: string;
  let work: StepWork;
  let service: VariantWorkService;

  async function write(
    written: Record<string, string | Uint8Array>,
  ): Promise<void> {
    for (const [path, content] of Object.entries(written)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
  }

  async function setAside(): Promise<string[]> {
    const start = git(root, "rev-parse", "HEAD");
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "variant");
    const commit = git(root, "rev-parse", "HEAD");
    await service.keptAside(work, { place: CAREFUL, start, commit });
    const entries = await readdir(files, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        join(entry.parentPath, entry.name).slice(files.length + 1),
      )
      .toSorted();
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-work-")));
    root = join(top, "repo");
    files = `${root}/.verdikt/runs/r1/try/careful/files`;
    await mkdir(root);
    git(root, "init", "--quiet", "--initial-branch=main");
    await write({ "gone.txt": "going\n", "kept.txt": "kept\n" });
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "first");
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      imports: [CoreVariantModule],
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
          env: ENV,
        }),
        realVariantDisk(processes.service),
      ],
    });
    service = bed.module.get(VariantWorkService);
    work = {
      workspace: { worktree: root, taskFolder: null },
      step: { worktree: root, taskId: TASK_ID, key: "r1", folder: "try" },
      variantStep: {
        keep: "artifacts",
        state: [],
        budget: null,
        workspace: "shared",
      },
    };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await processes.close();
    await rm(top, { recursive: true, force: true });
  });

  it("asks git a few questions per batch to set many files aside, not two per file", async () => {
    await write(many("changed"));
    const asked = vi.spyOn(processes.service, "run");

    await expect(setAside()).resolves.toHaveLength(MANY);

    expect(asked.mock.calls.length).toBeLessThan(MANY / 2);
    for (const [path, text] of Object.entries(many("changed"))) {
      await expect(readFile(join(files, path), "utf8")).resolves.toBe(text);
    }
  });

  it("holds the content of a bounded number of files at once", async () => {
    await write(many("changed"));
    const reads = bed.module.get(GitService);
    const treeFile = reads.treeFile.bind(reads);
    let open = 0;
    let most = 0;
    vi.spyOn(reads, "treeFile").mockImplementation(async (input) => {
      open += 1;
      most = Math.max(most, open);
      const blob = await treeFile(input);
      open -= 1;
      return blob;
    });

    await setAside();

    expect(most).toBeLessThanOrEqual(16);
  });

  it("writes the bytes of a binary, an executable and a name with spaces, and neither a link nor a deleted file", async () => {
    const bytes = new Uint8Array([0, 255, 10, 13, 0, 1]);
    await write({
      "logo.bin": bytes,
      "run.sh": "#!/bin/sh\n",
      "été/a file [1].txt": "named\n",
      "empty.txt": "",
    });
    await chmod(join(root, "run.sh"), 0o755);
    await symlink("kept.txt", join(root, "link.txt"));
    await rm(join(root, "gone.txt"));

    await expect(setAside()).resolves.toEqual([
      "empty.txt",
      "logo.bin",
      "run.sh",
      "été/a file [1].txt",
    ]);

    await expect(readFile(join(files, "logo.bin"))).resolves.toEqual(
      Buffer.from(bytes),
    );
  });

  it("leaves out the one file git cannot read, and sets aside those read with it", async () => {
    await write({
      ...many("changed"),
      "src/05.ts": randomBytes(4096).toString("hex"),
    });
    git(root, "add", "--all");
    const object = git(root, "rev-parse", ":src/05.ts");
    const stored = join(
      root,
      ".git/objects",
      object.slice(0, 2),
      object.slice(2),
    );
    const start = git(root, "rev-parse", "HEAD");
    git(root, "commit", "--quiet", "-m", "variant");
    const commit = git(root, "rev-parse", "HEAD");
    const changes = await bed.module
      .get(GitService)
      .changesBetween({ root, from: start, to: commit });
    vi.spyOn(bed.module.get(GitService), "changesBetween").mockResolvedValue(
      changes,
    );
    await chmod(stored, 0o644);
    await truncate(stored, 1024);

    await service.keptAside(work, { place: CAREFUL, start, commit });

    const kept = await readdir(join(files, "src"));
    expect(kept).toHaveLength(MANY - 1);
    expect(kept).not.toContain("05.ts");
  });
});
