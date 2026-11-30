export interface LockedFolders {
  isPickedUp(taskId: string): Promise<boolean>;
  lockedFolderOf(taskId: string): Promise<string | null>;
}

export interface SessionStartInput {
  sessionId: string;
  folders?: LockedFolders;
}

export const NO_LOCKED_FOLDER: LockedFolders = {
  isPickedUp: () => Promise.resolve(false),
  lockedFolderOf: () => Promise.resolve(null),
};
