import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import type {
  MemberTaskPage,
  SharedTaskNames,
} from "@repo/core/modules/team/domain/member-task/member-task.types";

export const MEMBER_TASK_REPOSITORY = Symbol("MEMBER_TASK_REPOSITORY");

export interface MemberTaskRepositoryPort extends RepositoryPort<MemberTaskAggregate> {
  findByIds(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<MemberTaskAggregate[]>;
  findArchived(orgId: string): Promise<MemberTaskAggregate[]>;
  findByDocumentIds(
    documentIds: readonly string[],
  ): Promise<MemberTaskAggregate[]>;
  applyRemote(page: MemberTaskPage): Promise<void>;
  keepNames(names: SharedTaskNames): Promise<void>;
  leaveOrganisation(orgId: string): Promise<void>;
}
