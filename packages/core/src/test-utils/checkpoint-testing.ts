import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CoreCheckpointModule } from "@repo/core/modules/checkpoint/checkpoint.module";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import {
  type RunBranch,
  RunBranchesService,
} from "@repo/core/modules/checkpoint/services/run-branches/run-branches.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";

export const GIT_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

export type GitCommand = (cwd: string, ...args: string[]) => string;

export interface WorktreeState {
  files: Record<string, string>;
  head: string;
  commit: string;
  index: string;
  status: string;
  branches: string;
  shown: string | null;
}

export interface CheckpointBed {
  bed: TaskCreationBed;
  checkpoints: CheckpointService;
  top: string;
  repo: string;
  root: string;
  folder: string;
  branch: string;
  write: (files: Record<string, string>) => Promise<void>;
  filesNow: () => Promise<Record<string, string>>;
  everything: () => Promise<WorktreeState>;
  close: () => Promise<void>;
}

async function filesIn(root: string): Promise<Record<string, string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name !== ".git")
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
  const texts = await Promise.all(files.map((path) => readFile(path, "utf8")));
  return Object.fromEntries(
    files.map((path, index) => [
      path.slice(root.length + 1),
      texts[index] ?? "",
    ]),
  );
}

export async function bootCheckpoints(
  taskId: string,
  git: GitCommand,
): Promise<CheckpointBed> {
  const top = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-checkpoint-")),
  );
  const repo = join(top, "platform");
  git(top, "init", "--quiet", "--initial-branch=main", repo);
  await writeFile(join(repo, "app.ts"), "start\n");
  await writeFile(join(repo, ".gitignore"), ".env\nnode_modules/\n");
  await mkdir(join(repo, ".verdikt/flows"), { recursive: true });
  await writeFile(join(repo, ".verdikt/flows/ship.yml"), "the flow\n");
  git(repo, "add", "--all");
  git(repo, "commit", "--quiet", "-m", "first");
  const processes = await bootRealProcessService();
  const bed = await bootTaskCreation({
    imports: [CoreCheckpointModule],
    overrides: realGitAndDisk({
      processes: processes.service,
      path: GIT_ENV.PATH,
      keptDocuments: join(top, "archived-documents"),
      env: GIT_ENV,
    }),
  });
  const worktrees = bed.module.get(WorktreeService);
  const view = await worktrees.create(
    {
      taskId,
      repoId: await bed.seedRepo(repo),
      repoRoot: repo,
      repoName: "platform",
      title: "Ship",
      prompt: "Ship",
    },
    () => Promise.resolve(),
  );
  const root = view.path ?? "";
  const write = async (files: Record<string, string>): Promise<void> => {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  };
  await write({ ".env": "SECRET=1\n", "node_modules/a.js": "a\n" });
  return {
    bed,
    checkpoints: bed.module.get(CheckpointService),
    top,
    repo,
    root,
    folder: (await worktrees.taskFolderOf(taskId)) ?? "",
    branch: git(root, "symbolic-ref", "--short", "HEAD"),
    write,
    filesNow: () => filesIn(root),
    everything: async () => ({
      files: await filesIn(root),
      head: git(root, "symbolic-ref", "HEAD"),
      commit: git(root, "rev-parse", "HEAD"),
      index: git(root, "ls-files", "--stage"),
      status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
      branches: git(root, "for-each-ref", "refs/heads"),
      shown: (await worktrees.forTasks([taskId])).get(taskId)?.branch ?? null,
    }),
    close: async () => {
      await bed.module.close();
      await processes.close();
      await rm(top, { recursive: true, force: true });
    },
  };
}

export function runBranchesOf(
  { module }: Pick<TaskCreationBed, "module">,
  taskId: string,
): Promise<RunBranch[]> {
  return module.get(RunBranchesService, { strict: false }).ofTasks([taskId]);
}
