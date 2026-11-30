export interface LockedFolders {
  lockedFolderOf(taskId: string): Promise<string | null>;
}

export interface SessionStartInput {
  sessionId: string;
  folders?: LockedFolders;
}

export const NO_LOCKED_FOLDER: LockedFolders = {
  lockedFolderOf: () => Promise.resolve(null),
};
