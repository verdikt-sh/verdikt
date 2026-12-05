export const FILE_WATCHER_PORT = Symbol("FILE_WATCHER_PORT");

export type FileWatchSignal = "changed" | "lost";

export interface FileWatchInput {
  folder: string;
  keep: (name: string) => boolean;
  onSignal: (signal: FileWatchSignal) => void;
}

export interface FileWatch {
  stop(): Promise<void>;
}

export interface FileWatcherPort {
  watch(input: FileWatchInput): Promise<FileWatch | null>;
}
