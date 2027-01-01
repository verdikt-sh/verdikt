export const STORED_FILES_PORT = Symbol("STORED_FILES_PORT");

export interface NamedInFolders {
  folders: readonly string[];
  names: readonly string[];
}

export interface PathsInFolder {
  folder: string;
  paths: readonly string[];
}

export interface StoredFilesPort {
  bytesOf(paths: readonly string[]): Promise<ReadonlyMap<string, number>>;
  bytesInside(input: PathsInFolder): Promise<ReadonlyMap<string, number>>;
  writtenAtOf(paths: readonly string[]): Promise<ReadonlyMap<string, number>>;
  namesIn(folder: string): Promise<string[]>;
  namedIn(input: NamedInFolders): Promise<string[]>;
  remove(paths: readonly string[]): Promise<void>;
}
