import type { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

type GitUncommitted = NonNullable<
  Awaited<ReturnType<WorktreeService["uncommittedOf"]>>
>;

export type ListedUncommitted = Extract<GitUncommitted, { kind: "listed" }>;

export type Uncommitted =
  | ListedUncommitted
  | { kind: "unknown" }
  | { kind: "none" };

export interface ListUncommittedResponseDto {
  uncommitted: Uncommitted;
  teardown: boolean;
}
