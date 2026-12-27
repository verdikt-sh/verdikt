import { homedir } from "node:os";

export interface FolderWorld {
  readonly cwd: () => string;
  readonly pwd: string | null;
}

export function currentFolder({ cwd, pwd }: FolderWorld): string {
  try {
    return cwd();
  } catch {
    return pwd === null || pwd === "" ? homedir() : pwd;
  }
}
