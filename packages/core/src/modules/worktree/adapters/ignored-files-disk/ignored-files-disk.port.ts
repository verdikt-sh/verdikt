export const IGNORED_FILES_DISK_PORT = Symbol("IGNORED_FILES_DISK_PORT");

export type PathMatch = (path: string) => boolean;

export interface IgnoredFile {
  path: string;
  bytes: number;
}

export interface IgnoredFilesFound {
  files: IgnoredFile[];
  held: string[];
}

export interface FindIgnoredInput {
  worktree: string;
  ignored: readonly string[];
  matches: PathMatch;
}

export interface WorktreePathInput {
  worktree: string;
  path: string;
}

export interface WorktreePathsInput {
  worktree: string;
  paths: readonly string[];
}

export interface FileSetAside extends WorktreePathInput {
  aside: string;
}

export interface LeftAsideInput {
  folder: string;
  before: Date;
}

export interface IgnoredFilesDiskPort {
  find(input: FindIgnoredInput): Promise<IgnoredFilesFound>;
  setAside(input: WorktreePathInput): Promise<FileSetAside | null>;
  putBack(file: FileSetAside): Promise<void>;
  discard(file: FileSetAside): Promise<number | null>;
  clearLeftAside(input: LeftAsideInput): Promise<void>;
  sizesOf(input: WorktreePathsInput): Promise<IgnoredFile[]>;
}
