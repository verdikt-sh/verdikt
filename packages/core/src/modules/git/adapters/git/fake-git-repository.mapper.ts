import type { FakeCommitInput } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import type { UncommittedFile } from "@repo/core/modules/git/adapters/git/git.port";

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
