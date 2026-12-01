export const LOCKED_COPIES_DISK_PORT = Symbol("LOCKED_COPIES_DISK_PORT");

export const LOCKED_COPIES_ROOT = ".verdikt/tasks";

export const LOCKED_COPIES_IGNORE = { name: ".gitignore", text: "*\n" };

export interface LockedCopy {
  path: string;
  content: Uint8Array;
}

export interface LockedCopiesContent {
  folder: string;
  files: LockedCopy[];
  kept: string[];
}

export type LockedCopiesFiles = Omit<LockedCopiesContent, "folder">;

export interface LockedCopiesWritten {
  written: number;
  removed: number;
}

export interface LockedCopiesWriteInput {
  worktreePath: string;
  content: LockedCopiesContent;
}

export interface LockedCopiesRemoveInput {
  worktreePath: string;
  folder: string;
}

export interface LockedCopiesDiskPort {
  write(input: LockedCopiesWriteInput): Promise<LockedCopiesWritten>;
  remove(input: LockedCopiesRemoveInput): Promise<void>;
}
