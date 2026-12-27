export const WORKTREE_FILES_PORT = Symbol("WORKTREE_FILES_PORT");

export interface WorktreeFilesInput {
  id: string;
  worktree: string;
  slug: string | null;
  maxFiles: number;
}

export interface WorktreeFileListing {
  files: string[];
  truncated: boolean;
}

export interface WorktreeFilesPort {
  list(input: WorktreeFilesInput): Promise<WorktreeFileListing | null>;
}
