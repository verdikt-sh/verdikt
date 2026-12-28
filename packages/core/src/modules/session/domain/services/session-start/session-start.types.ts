import type { SessionChoices } from "@repo/core/modules/session/domain/session/session.aggregate";

export type TaskLock =
  | { kind: "none" }
  | { kind: "folder"; folder: string | null }
  | { kind: "refused"; reason: "put-down" | "archived" | "gone" };

export interface LockedFolders {
  lockOf(taskId: string): Promise<TaskLock>;
}

export interface SessionPlaced {
  taskId: string;
  laneId: string | null;
}

export type FolderOfSession = (
  session: SessionPlaced,
) => Promise<string | null>;

export interface SessionStartInput {
  sessionId: string;
  folders?: LockedFolders;
  signal?: AbortSignal;
  runId?: string | null;
  folderOf?: FolderOfSession;
}

export const NO_LOCKED_FOLDER: LockedFolders = {
  lockOf: () => Promise.resolve({ kind: "none" }),
};

export const NO_SESSION_FOLDER: FolderOfSession = () => Promise.resolve(null);

export interface SessionStart {
  taskId: string;
  laneId: string | null;
  command: string;
  args: string[];
  env: Record<string, string>;
  tellsStatus: boolean;
  noticeIn: (folder: string) => Promise<string | null>;
  requireIn: (folder: string) => Promise<void>;
}

export interface NewSession extends SessionChoices {
  id: string;
  taskId: string;
  prompt: string;
}

export interface NewSessionInput extends NewSession {
  agent?: string | null;
  laneId?: string | null;
  taskTitled?: boolean;
}
