export const GIT_PORT = Symbol("GIT_PORT");

export type GitFailure =
  | "repo-missing"
  | "base-missing"
  | "branch-unavailable"
  | "path-taken"
  | "timed-out"
  | "unknown";

export interface GitRepository {
  root: string;
}

export interface GitBranchRef {
  ref: string;
  name: string;
  place: "remote" | "local";
}

export interface GitRepositoryInput {
  git: string;
  root: string;
}

export interface FindRepositoryInput {
  git: string;
  folder: string;
}

export interface AddWorktreeInput extends GitRepositoryInput {
  path: string;
  branch: string | null;
  base: string;
  lockReason: string;
  create: boolean;
  force: boolean;
}

export interface AddDetachedWorktreeInput extends GitRepositoryInput {
  path: string;
  commit: string;
}

export interface UncommittedFile {
  path: string;
  status: "modified" | "untracked" | "added" | "deleted";
  added: number | null;
  removed: number | null;
}

export type GitUncommitted =
  | { kind: "listed"; files: UncommittedFile[]; total: number }
  | { kind: "timed-out" }
  | { kind: "unreadable" };

export interface GitUncommittedInput {
  git: string;
  worktree: string;
  timeoutMs?: number;
}

export type GitBranchPlace = "local" | "remote" | "ambiguous";

export interface GitBranchInput extends GitRepositoryInput {
  branch: string;
}

export interface GitWorktreeEntry {
  path: string;
  branch: string | null;
  head: string | null;
  main: boolean;
  locked: string | null;
  prunable: boolean;
}

export type GitRemoval =
  | "removed"
  | "dirty"
  | "locked"
  | "not-registered"
  | "timed-out"
  | "failed";

export interface GitWorktreePathInput extends GitRepositoryInput {
  path: string;
}

export interface GitLockInput extends GitWorktreePathInput {
  reason: string;
}

export type GitRemoveForce = boolean | "even-locked";

export interface GitRemoveInput extends GitWorktreePathInput {
  force: GitRemoveForce;
}

export interface GitBaseRef {
  name: string;
  commit: string;
  refFile: string;
}

export interface GitTreeFilesInput extends GitRepositoryInput {
  commit: string;
  folder: string;
  keep: (path: string) => boolean;
  maxBytes: number;
}

export interface GitTreeFile {
  path: string;
  source: string;
  text: string;
  bytes: Uint8Array;
  executable: boolean;
}

export interface GitTreeFileInput extends GitRepositoryInput {
  commit: string;
  path: string;
  maxBytes: number;
}

export interface GitTreeBlob {
  mode: "file" | "link" | "other" | "unread";
  bytes: Uint8Array | null;
}

export interface GitPathsInput extends GitRepositoryInput {
  paths: readonly string[];
}

export interface GitChangedFilesInput extends GitPathsInput {
  commit: string;
}

export interface GitRestoreInput extends GitRepositoryInput {
  commit: string;
  paths: string[];
}

export interface GitSnapshotInput extends GitRepositoryInput {
  parent: string;
  message: string;
  whole?: { ignored: readonly string[] };
  folders?: readonly string[];
  fromIndex?: boolean;
  staged?: boolean;
}

export interface GitSetRefInput extends GitRepositoryInput {
  ref: string;
  commit: string;
}

export interface GitRefPrefixInput extends GitRepositoryInput {
  prefix: string;
}

export interface GitFetchInput extends GitRepositoryInput {
  remote: string;
}

export interface GitRefInput extends GitRepositoryInput {
  ref: string;
}

export interface GitBetweenInput extends GitRepositoryInput {
  from: string;
  to: string;
}

export interface GitMergeInput extends GitRepositoryInput {
  base: string;
  ours: string;
  theirs: string;
}

export interface GitTakePathsInput extends GitRepositoryInput {
  tree: string;
  from: string;
  paths: readonly string[];
  renamed?: ReadonlyMap<string, string>;
}

export interface GitCommitTreeInput extends GitRepositoryInput {
  tree: string;
  parent: string;
  message: string;
}

export interface GitResetHeadInput extends GitRepositoryInput {
  commit: string;
}

export interface GitRevisionInput extends GitRepositoryInput {
  revision: string;
}

export type GitChangeKind = "added" | "modified" | "deleted";

export interface GitChange {
  path: string;
  change: GitChangeKind;
  added: number | null;
  removed: number | null;
}

export type GitConflictKind = "content" | "binary" | "deleted" | "tangled";

export interface GitConflictFile {
  path: string;
  name: string;
  kind: GitConflictKind;
  ours: boolean;
  theirs: boolean;
}

export type GitMerge =
  | { kind: "merged"; tree: string }
  | {
      kind: "conflict";
      paths: string[];
      files: GitConflictFile[];
      tree: string;
    }
  | { kind: "failed" };

export interface GitIgnoredPort {
  list(input: GitRepositoryInput): Promise<string[] | null>;
  seen(input: GitRepositoryInput): Promise<string[] | null>;
  among(input: GitPathsInput): Promise<Set<string> | null>;
}

export interface GitPort {
  readonly ignored: GitIgnoredPort;
  locate(searchPath: string): Promise<string | null>;
  developerToolsInstalled(): Promise<boolean>;
  version(executable: string): Promise<string | null>;
  findRepository(input: FindRepositoryInput): Promise<GitRepository | null>;
  userName(input: GitRepositoryInput): Promise<string | null>;
  remoteUrls(input: GitRepositoryInput): Promise<string[]>;
  originUrl(input: GitRepositoryInput): Promise<string | null>;
  defaultBase(input: GitRepositoryInput): Promise<string | null>;
  branches(input: GitRepositoryInput): Promise<string[]>;
  addWorktree(input: AddWorktreeInput): Promise<GitFailure | null>;
  addDetachedWorktree(input: AddDetachedWorktreeInput): Promise<boolean>;
  worktrees(input: GitRepositoryInput): Promise<GitWorktreeEntry[] | null>;
  lockWorktree(input: GitLockInput): Promise<boolean>;
  unlockWorktree(input: GitWorktreePathInput): Promise<boolean>;
  removeWorktree(input: GitRemoveInput): Promise<GitRemoval>;
  uncommitted(input: GitUncommittedInput): Promise<GitUncommitted>;
  branchPlace(input: GitBranchInput): Promise<GitBranchPlace | null>;
  head(input: GitRepositoryInput): Promise<string | null>;
  currentBranch(input: GitRepositoryInput): Promise<string | null>;
  restoreFiles(input: GitRestoreInput): Promise<boolean>;
  baseRef(input: GitRepositoryInput): Promise<GitBaseRef | null>;
  refAt(input: GitRefInput): Promise<GitBaseRef | null>;
  branchRefs(input: GitRepositoryInput): Promise<GitBranchRef[]>;
  mergeBase(input: GitBetweenInput): Promise<string | null>;
  remoteRefsFolder(input: GitRepositoryInput): Promise<string | null>;
  treeFiles(input: GitTreeFilesInput): Promise<GitTreeFile[] | null>;
  ignoredPaths(input: GitPathsInput): Promise<Set<string> | null>;
  heldFiles(input: GitPathsInput): Promise<Set<string> | null>;
  setAsideFiles(input: GitPathsInput): Promise<Set<string> | null>;
  recasedFiles(input: GitChangedFilesInput): Promise<Set<string> | null>;
  changedFiles(input: GitChangedFilesInput): Promise<Set<string> | null>;
  treeFile(input: GitTreeFileInput): Promise<GitTreeBlob | null>;
  fetch(input: GitFetchInput): Promise<boolean>;
  snapshot(input: GitSnapshotInput): Promise<string | null>;
  setRef(input: GitSetRefInput): Promise<boolean>;
  deleteRefs(input: GitRefPrefixInput): Promise<boolean>;
  changesBetween(input: GitBetweenInput): Promise<GitChange[] | null>;
  mergeTrees(input: GitMergeInput): Promise<GitMerge>;
  takePaths(input: GitTakePathsInput): Promise<string | null>;
  writeTree(input: GitBetweenInput): Promise<boolean>;
  commitTree(input: GitCommitTreeInput): Promise<string | null>;
  resetHead(input: GitResetHeadInput): Promise<boolean>;
  commitOf(input: GitRevisionInput): Promise<string | null>;
}
