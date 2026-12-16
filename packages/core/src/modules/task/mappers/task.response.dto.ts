import type {
  SessionState,
  SessionStatus,
} from "@repo/core/modules/session/session.service";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";
import type {
  WorktreeFailure,
  WorktreeFetchFailure,
  WorktreeStatus,
} from "@repo/core/modules/worktree/worktree.service";

export interface TaskSessionResponseDto {
  id: string;
  title: string;
  status: SessionStatus;
  markedUnread: boolean;
  state: SessionState;
  lastActiveAt: Date;
  conversationMissing: boolean;
}

export interface TaskWorktreeBaseResponseDto {
  ref: string;
  commit: string;
  fetchFailed: WorktreeFetchFailure | null;
}

export interface TaskWorktreeResponseDto {
  status: WorktreeStatus;
  path: string | null;
  failure: WorktreeFailure | null;
  base: TaskWorktreeBaseResponseDto | null;
}

export interface TaskPickedUpResponseDto {
  memberName: string;
  memberTaskState: "on" | "off" | "archived" | "gone";
}

export interface TaskResponseDto {
  id: string;
  orgId: string | null;
  title: string;
  pinned: boolean;
  sessions: TaskSessionResponseDto[];
  repoName: string;
  branch: string | null;
  worktree: TaskWorktreeResponseDto;
  state: TaskState;
  pickedUp: TaskPickedUpResponseDto | null;
}
