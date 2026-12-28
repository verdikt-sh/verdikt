import type { SessionChoices } from "@repo/core/modules/session/domain/session/session.aggregate";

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
  signal?: AbortSignal;
  runId?: string | null;
}

export const NO_LOCKED_FOLDER: LockedFolders = {
  lockOf: () => Promise.resolve({ kind: "none" }),
};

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
