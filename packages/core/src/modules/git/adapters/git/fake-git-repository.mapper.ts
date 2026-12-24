import {
  FAKE_HEAD,
  type FakeCommitInput,
  type FakeTree,
} from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import { baseBranchOf } from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type {
  AddWorktreeInput,
  GitBaseRef,
  GitBranchPlace,
  GitFailure,
  GitRemoval,
  GitRemoveInput,
  GitWorktreeEntry,
  UncommittedFile,
} from "@repo/core/modules/git/adapters/git/git.port";

export const MODIFIED: UncommittedFile = {
  path: "file.txt",
  status: "modified",
  added: 1,
  removed: 1,
};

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
  fork: FakeCommit | null;
  fetched: FakeCommit | null;
  head: FakeTree | null;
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
    fork: null,
    fetched: null,
    head: null,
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

export function originMainOf({
  originHead,
  remotes,
}: FakeRepository): string | null {
  const origin = remotes.origin ?? [];
  const pointed = originHead?.replace("origin/", "") ?? null;
  if (
    originHead !== null &&
    (origin.length === 0 || (pointed !== null && origin.includes(pointed)))
  ) {
    return originHead;
  }
  const branch = baseBranchOf(origin);
  return branch === null ? null : `origin/${branch}`;
}

export function baseRefOf(repository: FakeRepository): GitBaseRef | null {
  const name = originMainOf(repository);
  return name === null
    ? null
    : {
        name,
        commit: repository.base?.commit ?? FAKE_HEAD,
        refFile: `${repository.root}/.git/refs/remotes/${name}`,
      };
}

function basesOf(repository: FakeRepository): string[] {
  const main = originMainOf(repository);
  return [
    ...repository.branches,
    ...(main === null ? [] : [main]),
    ...(repository.branches.length > 0 ? ["HEAD"] : []),
  ];
}

function branchHeld(
  repository: FakeRepository,
  { branch, create, force }: AddWorktreeInput,
): boolean {
  if (branch === null) {
    return false;
  }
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
    known,
  }: {
    input: AddWorktreeInput;
    taken: boolean;
    stale: RegisteredWorktree | null;
    known: boolean;
  },
): GitFailure | null {
  if (repository === null) {
    return "repo-missing";
  }
  if (input.branch === null && !known) {
    return "base-missing";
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
  const place =
    input.create || input.branch === null
      ? "local"
      : placeOf(repository, input.branch);
  return place === "local" || place === "remote" ? null : "unknown";
}

export function removalIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, path, force }: Omit<GitRemoveInput, "git">,
): GitRemoval {
  const repository = repositoryIn(repositories, root);
  if (path === repository?.root) {
    return "failed";
  }
  const found =
    repository?.worktrees.find((worktree) => worktree.path === path) ?? null;
  if (repository === null || found === null) {
    return "not-registered";
  }
  if (found.lockReason !== null && force !== "even-locked") {
    return "locked";
  }
  if (found.files.length > 0 && force === false) {
    return "dirty";
  }
  repository.worktrees = repository.worktrees.filter(
    (worktree) => worktree !== found,
  );
  return "removed";
}

export function linkedIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, path }: { root: string; path: string },
): RegisteredWorktree | null {
  const worktrees = repositories.get(root)?.worktrees ?? [];
  return worktrees.find((worktree) => worktree.path === path) ?? null;
}

export function registeredIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  path: string,
): RegisteredWorktree | null {
  for (const repository of repositories.values()) {
    const found =
      repository.worktrees.find((worktree) => worktree.path === path) ?? null;
    if (found !== null) {
      return found;
    }
  }
  return null;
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

export function repositoryIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  path: string,
): FakeRepository | null {
  const root = repositoryRootOf(repositories, path);
  return root === null ? null : (repositories.get(root) ?? null);
}

export function mergeBaseIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, to }: { root: string; to: string },
): string | null {
  const repository = repositoryIn(repositories, root);
  return repository === null ? null : (repository.fork?.commit ?? to);
}

export function detachedIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, path }: { root: string; path: string },
): boolean {
  const repository = repositoryIn(repositories, root);
  repository?.worktrees.push({
    path,
    branch: null,
    lockReason: null,
    folder: true,
    files: [],
  });
  return repository !== null;
}

export function addTo(
  repository: FakeRepository,
  { path, branch, lockReason }: AddWorktreeInput,
): void {
  if (branch !== null && !repository.branches.includes(branch)) {
    repository.branches.push(branch);
  }
  repository.worktrees = [
    ...repository.worktrees.filter((worktree) => worktree.path !== path),
    { path, branch, lockReason, folder: true, files: [] },
  ];
}

export function fetchInto(repository: FakeRepository): void {
  if (repository.fetched !== null) {
    repository.base = repository.fetched;
    repository.fetched = null;
  }
}

export function switchedIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { path, branch }: { path: string; branch: string | null },
): void {
  const found = registeredIn(repositories, path);
  const repository = repositoryIn(repositories, path);
  if (found === null || repository === null) {
    return;
  }
  found.branch = branch;
  if (branch !== null && !repository.branches.includes(branch)) {
    repository.branches.push(branch);
  }
}

export function entriesIn(
  repositories: ReadonlyMap<string, FakeRepository>,
  { root, headOf }: { root: string; headOf: (path: string) => string | null },
): GitWorktreeEntry[] | null {
  const repository = repositoryIn(repositories, root);
  if (repository === null) {
    return null;
  }
  const linked = repository.worktrees
    .map((worktree) => ({
      path: worktree.path,
      branch: worktree.branch,
      head: headOf(worktree.path),
      main: false,
      locked: worktree.lockReason,
      prunable: !worktree.folder && worktree.lockReason === null,
    }))
    .toSorted((left, right) => left.path.localeCompare(right.path));
  return [
    {
      path: repository.root,
      branch: repository.current,
      head: headOf(repository.root),
      main: true,
      locked: null,
      prunable: false,
    },
    ...linked,
  ];
}
