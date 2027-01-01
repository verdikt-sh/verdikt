import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  type MemberTaskState,
  PickedUpTaskAggregate,
} from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";
import type { PickedUpTaskTable } from "@repo/db/sqlite/tables/picked-up-task.table";
import type { Insertable, Selectable } from "kysely";

const MEMBER_TASK_STATES: readonly MemberTaskState[] = [
  "on",
  "off",
  "archived",
  "gone",
];

const TASK_STATES: readonly TaskState[] = ["on", "off"];

function memberTaskStateOf(state: string): MemberTaskState {
  return MEMBER_TASK_STATES.find((known) => known === state) ?? "on";
}

function taskStateOf(state: string): TaskState {
  return TASK_STATES.find((known) => known === state) ?? "on";
}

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
        taskFolder: row.task_folder,
        memberTaskState: memberTaskStateOf(row.member_task_state),
        putDownAt: row.put_down_at,
        state: taskStateOf(row.state),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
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
      task_folder: task.taskFolder,
      member_task_state: task.memberTaskState,
      put_down_at: task.putDownAt,
      state: task.storedState,
      created_at: task.createdAt,
      updated_at: task.updatedAt,
    };
  }
}
