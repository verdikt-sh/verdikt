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
        updated_at: await this.nextTime(taskId),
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
      .orderBy("updated_at")
      .orderBy("run_key")
      .execute();
    return rows.map((row) => ({
      taskId: row.task_id,
      runKey: row.run_key,
      branch: row.branch,
    }));
  }

  public async handsOver({
    taskId,
    runKey,
    former,
    branch,
  }: RunBranch & { former: string }): Promise<void> {
    await this.renamed({ taskId, from: runKey, to: former });
    await this.record({ taskId, runKey, branch });
  }

  public async givenBack({
    taskId,
    runKey,
    former,
  }: RunPlace & { former: string }): Promise<void> {
    const recorded = await this.ofTasks([taskId]);
    if (recorded.some((one) => one.runKey === former)) {
      await this.db
        .deleteFrom("run_branch")
        .where("task_id", "=", taskId)
        .where("run_key", "=", runKey)
        .execute();
      await this.renamed({ taskId, from: former, to: runKey });
    }
  }

  public async forget(taskId: string): Promise<void> {
    await this.db
      .deleteFrom("run_branch")
      .where("task_id", "=", taskId)
      .execute();
  }

  private async renamed({
    taskId,
    from,
    to,
  }: {
    taskId: string;
    from: string;
    to: string;
  }): Promise<void> {
    await this.db
      .updateTable("run_branch")
      .set({ run_key: to })
      .where("task_id", "=", taskId)
      .where("run_key", "=", from)
      .execute();
  }

  private async nextTime(taskId: string): Promise<Date> {
    const latest = await this.db
      .selectFrom("run_branch")
      .select("updated_at")
      .where("task_id", "=", taskId)
      .orderBy("updated_at", "desc")
      .limit(1)
      .executeTakeFirst();
    const now = this.clock.now();
    return latest !== undefined && latest.updated_at >= now
      ? new Date(latest.updated_at.getTime() + 1)
      : now;
  }
}
