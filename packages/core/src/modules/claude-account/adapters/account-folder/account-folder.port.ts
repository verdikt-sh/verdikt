export const ACCOUNT_FOLDER_PORT = Symbol("ACCOUNT_FOLDER_PORT");

export type FolderEntry = "missing" | "link" | "folder" | "file";

export interface AccountFolderOptions {
  root: string;
}

export interface NewFile {
  path: string;
  text: string;
  mode: number;
}

export interface AccountFolderPort {
  root(): string;
  entryAt(path: string): Promise<FolderEntry>;
  foldersIn(path: string): Promise<string[]>;
  readText(path: string): Promise<string | null>;
  makeFolder(path: string, mode: number): Promise<void>;
  writeNewFile(file: NewFile): Promise<void>;
  link(target: string, path: string): Promise<void>;
  removeFolder(folder: string): Promise<void>;
  removeLeftovers(): Promise<void>;
}
