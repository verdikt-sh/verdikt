import { Inject, Injectable } from "@nestjs/common";
import {
  CHECKPOINT_DB,
  type CheckpointDb,
} from "@repo/core/modules/checkpoint/database/checkpoint.tables";
import type { RunPlace } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { ClockService } from "@repo/core/modules/clock/clock.service";

export interface RunBranch extends RunPlace {
  branch: string;
}

@Injectable()
export class RunBranchesService {
  public constructor(
    @Inject(CHECKPOINT_DB) private readonly db: CheckpointDb,
    private readonly clock: ClockService,
  ) {}

  public async record({ taskId, runKey, branch }: RunBranch): Promise<void> {
    await this.db
      .insertInto("run_branch")
      .values({
        task_id: taskId,
        run_key: runKey,
        branch,
        updated_at: this.clock.now(),
      })
      .onConflict((conflict) =>
        conflict.columns(["task_id", "run_key"]).doUpdateSet((update) => ({
          branch: update.ref("excluded.branch"),
          updated_at: update.ref("excluded.updated_at"),
        })),
      )
      .execute();
  }

  public async ofTasks(taskIds: readonly string[]): Promise<RunBranch[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("run_branch")
      .select(["task_id", "run_key", "branch"])
      .where("task_id", "in", taskIds)
      .execute();
    return rows.map((row) => ({
      taskId: row.task_id,
      runKey: row.run_key,
      branch: row.branch,
    }));
  }

  public async forget(taskId: string): Promise<void> {
    await this.db
      .deleteFrom("run_branch")
      .where("task_id", "=", taskId)
      .execute();
  }
}
