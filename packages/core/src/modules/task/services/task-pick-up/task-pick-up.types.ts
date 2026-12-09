import type { MemberTaskState } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { LockedCopiesProvider } from "@repo/core/modules/worktree/worktree.service";

export interface PickUpInput {
  taskId: string;
  repoId: string;
  orgId: string;
  memberId: string;
  memberName: string;
  title: string;
  taskFolder: string | null;
  memberTaskState: MemberTaskState;
  lockedCopies: LockedCopiesProvider;
}
