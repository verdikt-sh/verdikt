export type TaskLock =
  | { kind: "none" }
  | { kind: "folder"; folder: string | null }
  | { kind: "refused"; reason: "put-down" | "archived" | "gone" };

export interface LockedFolders {
  lockOf(taskId: string): Promise<TaskLock>;
}

export interface SessionStartInput {
  sessionId: string;
  folders?: LockedFolders;
}

export const NO_LOCKED_FOLDER: LockedFolders = {
  lockOf: () => Promise.resolve({ kind: "none" }),
};
