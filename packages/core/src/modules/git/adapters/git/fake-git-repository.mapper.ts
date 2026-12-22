import type { FakeCommitInput } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import type {
  AddWorktreeInput,
  GitBranchPlace,
  GitFailure,
  GitRemoval,
  GitRemoveInput,
  UncommittedFile,
} from "@repo/core/modules/git/adapters/git/git.port";

export interface FakeGitRepositoryInput {
  root: string;
  folders?: string[];
  userName?: string | null;
  originUrl?: string | null;
  originHead?: string | null;
  current?: string | null;
  branches?: string[];
  remotes?: Record<string, string[]>;
}

export interface FakeWorktree {
  path: string;
  branch: string | null;
  lockReason: string | null;
}

export interface RegisteredWorktree extends FakeWorktree {
  folder: boolean;
  files: UncommittedFile[];
}

export interface FakeRepository {
  root: string;
  folders: string[];
  userName: string | null;
  originUrl: string | null;
  originHead: string | null;
  current: string | null;
  branches: string[];
  remotes: Record<string, string[]>;
  worktrees: RegisteredWorktree[];
  base: FakeCommit | null;
  fetched: FakeCommit | null;
}

export type FakeCommit = Omit<FakeCommitInput, "root">;

export function fakeRepositoryOf(
  input: FakeGitRepositoryInput,
): FakeRepository {
  const current = input.current === undefined ? "main" : input.current;
  return {
    root: input.root,
    folders: input.folders ?? [],
    userName: input.userName ?? null,
    originUrl: input.originUrl ?? null,
    originHead: input.originHead ?? null,
    current,
    branches: input.branches ?? (current === null ? [] : [current]),
    remotes: input.remotes ?? {},
    worktrees: [],
    base: null,
    fetched: null,
  };
}

export function placeOf(
  repository: FakeRepository,
  branch: string,
): GitBranchPlace | null {
  if (repository.branches.includes(branch)) {
    return "local";
  }
  const holders = Object.values(repository.remotes).filter((branches) =>
    branches.includes(branch),
  ).length;
  if (holders === 0) {
    return null;
  }
  return holders === 1 ? "remote" : "ambiguous";
}

function basesOf(repository: FakeRepository): string[] {
  return [
    ...repository.branches,
    ...(repository.originHead === null ? [] : [repository.originHead]),
    ...(repository.branches.length > 0 ? ["HEAD"] : []),
  ];
}

function branchHeld(
  repository: FakeRepository,
  { branch, create, force }: AddWorktreeInput,
): boolean {
  if (!create) {
    return (
      !force &&
      repository.worktrees.some((worktree) => worktree.branch === branch)
    );
  }
  const wanted = branch.toLowerCase();
  return repository.branches.some((name) => {
    const existing = name.toLowerCase();
    return (
      existing === wanted ||
      existing.startsWith(`${wanted}/`) ||
      wanted.startsWith(`${existing}/`)
    );
  });
}

export function failureOf(
  repository: FakeRepository | null,
  {
    input,
    taken,
    stale,
  }: {
    input: AddWorktreeInput;
    taken: boolean;
    stale: RegisteredWorktree | null;
  },
): GitFailure | null {
  if (repository === null) {
    return "repo-missing";
  }
  if (input.create && !basesOf(repository).includes(input.base)) {
    return "base-missing";
  }
  if (taken) {
    return "path-taken";
  }
  const replaced = stale !== null && input.force && stale.lockReason === null;
  const held = branchHeld(repository, input);
  if ((stale !== null && !replaced) || held) {
    return held ? "branch-unavailable" : "unknown";
  }
  const place = input.create ? "local" : placeOf(repository, input.branch);
  return place === "local" || place === "remote" ? null : "unknown";
}

export function removalIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, path, force }: Omit<GitRemoveInput, "git">,
): GitRemoval {
  const repository = repositories.get(root) ?? null;
  if (path === root && repository !== null) {
    return "failed";
  }
  const found =
    repository?.worktrees.find((worktree) => worktree.path === path) ?? null;
  if (repository === null || found === null) {
    return "not-registered";
  }
  if (found.lockReason !== null) {
    return "locked";
  }
  if (found.files.length > 0 && !force) {
    return "dirty";
  }
  repository.worktrees = repository.worktrees.filter(
    (worktree) => worktree !== found,
  );
  return "removed";
}

export function repositoryRootOf(
  repositories: ReadonlyMap<string, FakeRepository>,
  path: string,
): string | null {
  if (repositories.has(path)) {
    return path;
  }
  return (
    [...repositories.values()].find((repository) =>
      repository.worktrees.some((worktree) => worktree.path === path),
    )?.root ?? null
  );
}
