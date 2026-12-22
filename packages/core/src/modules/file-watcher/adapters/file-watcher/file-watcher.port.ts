import { relative, sep } from "node:path";

export const FILE_WATCHER_PORT = Symbol("FILE_WATCHER_PORT");

export type FileWatchSignal = "changed" | "lost";

export interface FileWatchInput {
  folder: string;
  depth?: number;
  keep: (name: string) => boolean;
  onSignal: (signal: FileWatchSignal) => void;
}

export interface FileWatch {
  stop(): Promise<void>;
}

export interface FileWatcherPort {
  watch(input: FileWatchInput): Promise<FileWatch | null>;
}

export function watchedNameOf(
  input: FileWatchInput,
  path: string,
): string | null {
  const parts = relative(input.folder, path).split(sep);
  const outside = parts[0] === "" || parts[0] === "..";
  return outside || parts.length - 1 > (input.depth ?? 0)
    ? null
    : parts.join("/");
}
