export interface RepoView {
  id: string;
  root: string;
  name: string;
  startRef: string | null;
}

export interface RepoIdentity {
  remote: string | null;
  name: string;
}

export interface RepoBase {
  ref: string;
  commit: string;
  refFile: string;
}

export interface RepoBranch {
  ref: string;
  name: string;
  place: "remote" | "local";
  isDefault: boolean;
  checkedOut: boolean;
}

export interface RepoStartInput {
  root: string;
  ref: string | null;
}

export interface StartRefAsk {
  startRef: string | null;
  taskId: string | null;
}

export interface RepoBaseFilesInput {
  root: string;
  commit: string;
  folder: string;
  keep: (path: string) => boolean;
  maxBytes: number;
}

export interface RepoFileChangeInput {
  root: string;
  path: string;
  commit: string | null;
}

export interface RepoForkInput {
  root: string;
  base: Pick<RepoBase, "commit">;
}

export interface RepoWorktreeInput {
  root: string;
  worktree: string;
  startRef: string | null;
}

export interface RepoFork {
  head: string | null;
  fork: string | null;
}
