import type { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";

export interface MemberTaskPage {
  orgId: string;
  tasks: readonly MemberTaskAggregate[];
  outside: readonly string[];
  gone: readonly string[];
  strays: readonly StrayMemberDocument[];
  removedStrays: readonly string[];
}

export interface StrayMemberDocument {
  id: string;
  orgId: string;
  owner: string;
  taskId: string;
  path: string;
  contentHash: string;
  size: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SharedTaskNames {
  orgId: string;
  named: readonly { taskId: string; title: string; repoName: string | null }[];
  gone: readonly string[];
}
