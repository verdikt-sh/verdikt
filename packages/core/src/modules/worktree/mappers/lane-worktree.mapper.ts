import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import type { LaneWorktreeTable } from "@repo/db/sqlite/tables/lane-worktree.table";
import type { Insertable, Selectable } from "kysely";

export class LaneWorktreeMapper implements PersistenceMapper<
  LaneWorktreeAggregate,
  LaneWorktreeTable
> {
  public toDomain(row: Selectable<LaneWorktreeTable>): LaneWorktreeAggregate {
    return new LaneWorktreeAggregate({
      id: row.id,
      props: {
        taskId: row.task_id,
        runId: row.run_id,
        seq: row.seq,
        name: row.name,
        path: row.path,
        status: row.status,
        failure: row.failure,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    lane: LaneWorktreeAggregate,
  ): Insertable<LaneWorktreeTable> {
    return {
      id: lane.id,
      task_id: lane.taskId,
      run_id: lane.runId,
      seq: lane.seq,
      name: lane.name,
      path: lane.path,
      status: lane.status,
      failure: lane.failure,
      created_at: lane.createdAt,
      updated_at: lane.updatedAt,
    };
  }
}
