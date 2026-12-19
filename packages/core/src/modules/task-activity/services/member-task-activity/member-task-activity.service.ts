import { Inject, Injectable } from "@nestjs/common";
import {
  TASK_ACTIVITY_DB,
  type TaskActivityDb,
} from "@repo/core/modules/task-activity/database/task-activity.tables";
import type { TaskActivity } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";
import {
  activityOf,
  type MemberActivity,
} from "@repo/core/modules/task-activity/mappers/task-activity.mapper";

export interface MemberActivityRows {
  orgId: string;
  rows: readonly MemberActivity[];
}

@Injectable()
export class MemberTaskActivityService {
  public constructor(
    @Inject(TASK_ACTIVITY_DB) private readonly db: TaskActivityDb,
  ) {}

  public async upsert({ orgId, rows }: MemberActivityRows): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    await this.db
      .insertInto("member_task_activity")
      .values(
        rows.map(({ id, owner, updatedAt, fields }) => ({
          id,
          org_id: orgId,
          owner,
          updated_at: updatedAt,
          ...fields,
        })),
      )
      .onConflict((conflict) =>
        conflict.column("id").doUpdateSet((update) => ({
          org_id: update.ref("excluded.org_id"),
          owner: update.ref("excluded.owner"),
          updated_at: update.ref("excluded.updated_at"),
          flow_name: update.ref("excluded.flow_name"),
          personal: update.ref("excluded.personal"),
          run_status: update.ref("excluded.run_status"),
          step_name: update.ref("excluded.step_name"),
          step_round: update.ref("excluded.step_round"),
          step_index: update.ref("excluded.step_index"),
          step_count: update.ref("excluded.step_count"),
          sessions: update.ref("excluded.sessions"),
          working: update.ref("excluded.working"),
          needs_input: update.ref("excluded.needs_input"),
          failed: update.ref("excluded.failed"),
        })),
      )
      .execute();
  }

  public async remove(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("member_task_activity")
      .where("id", "in", ids)
      .execute();
  }

  public async forgetOrganisation(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("member_task_activity")
      .where("org_id", "=", orgId)
      .execute();
  }

  public async of(
    orgId: string,
    taskIds: readonly string[] | null,
  ): Promise<Map<string, TaskActivity>> {
    if (taskIds?.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .selectFrom("member_task_activity")
      .selectAll()
      .where("org_id", "=", orgId)
      .$if(taskIds !== null, (query) => query.where("id", "in", taskIds ?? []))
      .execute();
    return new Map(rows.map((row) => [row.id, activityOf(row)]));
  }
}
