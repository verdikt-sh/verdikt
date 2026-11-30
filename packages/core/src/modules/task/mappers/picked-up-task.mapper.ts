import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { PickedUpTaskTable } from "@repo/db/sqlite/tables/picked-up-task.table";
import type { Insertable, Selectable } from "kysely";

export class PickedUpTaskMapper implements PersistenceMapper<
  PickedUpTaskAggregate,
  PickedUpTaskTable
> {
  public toDomain(row: Selectable<PickedUpTaskTable>): PickedUpTaskAggregate {
    return new PickedUpTaskAggregate({
      id: row.task_id,
      props: {
        orgId: row.org_id,
        memberId: row.member_id,
        memberName: row.member_name,
        title: row.title,
        repoName: row.repo_name,
      },
      createdAt: row.created_at,
      updatedAt: row.created_at,
    });
  }

  public toPersistence(
    task: PickedUpTaskAggregate,
  ): Insertable<PickedUpTaskTable> {
    return {
      task_id: task.taskId,
      org_id: task.orgId,
      member_id: task.memberId,
      member_name: task.memberName,
      title: task.title,
      repo_name: task.repoName,
      created_at: task.createdAt,
    };
  }
}
