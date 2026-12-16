import type { FakeTree } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import type {
  AddWorktreeInput,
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
  branch: string;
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

export interface FakeCommit {
  commit: string;
  tree: FakeTree;
}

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

export function basesOf(repository: FakeRepository): string[] {
  return [
    ...repository.branches,
    ...(repository.originHead === null ? [] : [repository.originHead]),
    ...(repository.branches.length > 0 ? ["HEAD"] : []),
  ];
}

export function branchHeld(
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
