import type {
  GitBetweenInput,
  GitRefPrefixInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";

export const GIT_SWITCH_PORT = Symbol("GIT_SWITCH_PORT");

export type GitOperation =
  | "merge"
  | "rebase"
  | "cherry-pick"
  | "revert"
  | "bisect"
  | "conflict"
  | "locked";

export interface GitCheckpointInput extends GitRepositoryInput {
  message: string;
  folders: readonly string[];
}

export interface GitCheckpoint {
  commit: string;
  tree: string;
  head: string;
  branch: string | null;
}

export interface GitPathsSnapshotInput extends GitRepositoryInput {
  base: string;
  paths: readonly string[];
  message: string;
}

export interface GitIgnoredInput extends GitRepositoryInput {
  commit: string;
  paths: readonly string[];
}

export interface GitLocksInput extends GitRepositoryInput {
  since: Date;
}

export interface GitNewBranchInput extends GitRepositoryInput {
  branch: string;
  commit: string;
}

export interface GitCheckoutInput extends GitRepositoryInput {
  branch: string | null;
  commit: string;
  index: string;
}

export type GitObstacleKind =
  | "in-the-way"
  | "set-aside"
  | "filtered"
  | "nested";

export interface GitObstacle {
  kind: GitObstacleKind;
  paths: string[];
}

export interface GitListedRef {
  ref: string;
  commit: string;
  parent: string | null;
  at: Date;
}

export interface GitSwitchPort {
  operation(input: GitRepositoryInput): Promise<GitOperation | null>;
  checkpoint(input: GitCheckpointInput): Promise<GitCheckpoint | null>;
  ignoredIn(input: GitIgnoredInput): Promise<string[]>;
  clearLocks(input: GitLocksInput): Promise<boolean>;
  snapshotPaths(input: GitPathsSnapshotInput): Promise<string | null>;
  obstacle(input: GitBetweenInput): Promise<GitObstacle | null>;
  createBranch(input: GitNewBranchInput): Promise<boolean>;
  dropBranch(input: GitNewBranchInput): Promise<boolean>;
  checkOut(input: GitCheckoutInput): Promise<boolean>;
  refsUnder(input: GitRefPrefixInput): Promise<GitListedRef[]>;
}
