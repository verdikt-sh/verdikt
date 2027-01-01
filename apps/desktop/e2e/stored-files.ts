import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { createGitRepo, git } from "./git-repo.js";
import type { TestHome } from "./launch-app.js";
import { branchOf, seedRepo, type SeedTaskInput } from "./seed-tasks.js";

const DAY_MS = 86_400_000;

const IGNORES = ["node_modules/", "dist/", ".env", ""].join("\n");

const AUTHOR = [
  "-c",
  "user.name=Verdikt Test",
  "-c",
  "user.email=test@verdikt.invalid",
  "-c",
  "commit.gpgsign=false",
];

type StoredFiles = Readonly<Record<string, number>>;

export interface StoredTaskInput extends SeedTaskInput {
  id: string;
  tracked?: StoredFiles;
  ignored?: StoredFiles;
  untracked?: StoredFiles;
  runCode?: number;
}

export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function randomText(bytes: number): string {
  let seed = bytes + 1;
  const words: string[] = [];
  for (let written = 0; written < bytes; written += 8) {
    seed = (seed * 1_103_515 + 12_345) % 2_147_483_648;
    words.push(seed.toString(16).padStart(8, "0"));
  }
  return words.join("").slice(0, bytes);
}

function write(root: string, files: StoredFiles): void {
  for (const [path, bytes] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomText(bytes));
  }
}

function commitAll(folder: string, message: string): void {
  git(folder, "add", "--all", "--force");
  git(folder, ...AUTHOR, "commit", "--quiet", "--message", message);
}

function repoOf(userData: string, name: string): string {
  const root = createGitRepo(seedRepo(userData, name));
  writeFileSync(join(root, ".gitignore"), IGNORES);
  writeFileSync(join(root, "README.md"), `# ${name}\n`);
  commitAll(root, "start");
  return root;
}

function keepRunCode(repo: string, taskId: string, bytes: number): void {
  write(repo, { "run-code.txt": bytes });
  git(repo, "add", "--all");
  const commit = git(
    repo,
    ...AUTHOR,
    "commit-tree",
    git(repo, "write-tree"),
    "-p",
    "HEAD",
    "-m",
    "run",
  );
  git(repo, "update-ref", `refs/verdikt/checkpoints/${taskId}/run-1/1`, commit);
  git(repo, "reset", "--quiet", "--hard");
}

export function storedWorktree(home: TestHome, task: StoredTaskInput): string {
  const folder = task.title.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-");
  return join(
    realpathSync(home.home),
    "Verdikt",
    "worktrees",
    task.repoName ?? "platform",
    folder,
  );
}

export function storeTaskFiles(
  { userData, home }: { userData: string; home: TestHome },
  tasks: readonly StoredTaskInput[],
): SeedTaskInput[] {
  const repos = new Map<string, string>();
  return tasks.map((task) => {
    const name = task.repoName ?? "platform";
    const repo = repos.get(name) ?? repoOf(userData, name);
    repos.set(name, repo);
    if (task.runCode !== undefined) {
      keepRunCode(repo, task.id, task.runCode);
    }
    const worktree = storedWorktree(home, task);
    if (task.archivedAt === undefined) {
      const branch = branchOf(task.id);
      git(repo, "worktree", "add", "--quiet", "-b", branch, worktree);
      if (task.tracked !== undefined) {
        write(worktree, task.tracked);
        commitAll(worktree, task.title);
      }
      write(worktree, { ...task.ignored, ...task.untracked });
    }
    return { ...task, worktreePath: worktree };
  });
}
