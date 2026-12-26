import type { WorktreeFailure } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";

export const TASKS_FOLDER = ".verdikt/tasks";

export interface RemovalFacts {
  real: string | null;
  worktreesFolder: string | null;
  repoRoot: string | null;
  folder: boolean | null;
  sameDevice: boolean | null;
}

export interface WorktreeHead {
  branch: string | null;
  head: string | null;
}

export type NotRemovable =
  | "outside-worktrees"
  | "repo-root"
  | "other-device"
  | "not-a-folder";

export interface WorktreeStart {
  repoId: string | null;
  startRef: string | null;
}

export interface WorktreePlace {
  path: string;
  repoId: string | null;
}

export interface RepoPlace extends WorktreePlace {
  repoId: string;
}

export type WorktreeSettled =
  | { kind: "ready"; place: WorktreePlace }
  | { kind: "failed"; failure: WorktreeFailure };
