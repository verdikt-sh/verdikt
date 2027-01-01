import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";

export interface ReturnedTask {
  orgId: string;
  taskId: string;
  owner: string;
}

export interface ReturnUnderWay extends ReturnedTask {
  stage: "returning" | "following";
}

@Injectable()
export class SyncReturnedTaskService {
  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async begin(
    { orgId, taskId, owner, stage }: ReturnUnderWay,
    at: Date,
  ): Promise<void> {
    await this.db
      .insertInto("returned_task")
      .values({
        org_id: orgId,
        task_id: taskId,
        owner,
        stage,
        conversations: "not-asked",
        created_at: at,
      })
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doUpdateSet((update) => ({
          owner: update.ref("excluded.owner"),
          stage: update.ref("excluded.stage"),
          conversations: update
            .case()
            .when("returned_task.conversations", "=", "pending")
            .then("pending" as const)
            .else("not-asked" as const)
            .end(),
          created_at: update.ref("excluded.created_at"),
        })),
      )
      .execute();
  }

  public async end({ orgId, taskId }: ReturnedTask): Promise<void> {
    await this.db
      .updateTable("returned_task")
      .set({ stage: "returned", conversations: "pending" })
      .where("org_id", "=", orgId)
      .where("task_id", "=", taskId)
      .execute();
  }

  public async cancel({ orgId, taskId }: ReturnedTask): Promise<void> {
    await this.db
      .updateTable("returned_task")
      .set({ stage: "returned" })
      .where("org_id", "=", orgId)
      .where("task_id", "=", taskId)
      .where("conversations", "=", "pending")
      .execute();
    await this.db
      .deleteFrom("returned_task")
      .where("org_id", "=", orgId)
      .where("task_id", "=", taskId)
      .where("stage", "<>", "returned")
      .execute();
  }

  public async underWay(): Promise<ReturnUnderWay[]> {
    const rows = await this.db
      .selectFrom("returned_task")
      .select(["org_id", "task_id", "owner", "stage"])
      .where("stage", "<>", "returned")
      .orderBy("created_at")
      .orderBy("task_id")
      .execute();
    return rows.map((row) => ({
      orgId: row.org_id,
      taskId: row.task_id,
      owner: row.owner,
      stage: row.stage === "following" ? "following" : "returning",
    }));
  }

  public async withCopiesToDelete({
    orgId,
    owner,
  }: Omit<ReturnedTask, "taskId">): Promise<string[]> {
    const rows = await this.db
      .selectFrom("returned_task")
      .select("task_id")
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("stage", "=", "returned")
      .where("conversations", "=", "pending")
      .orderBy("created_at")
      .orderBy("task_id")
      .execute();
    return rows.map(({ task_id: taskId }) => taskId);
  }

  public async markCopiesDeleted({
    orgId,
    taskId,
  }: Omit<ReturnedTask, "owner">): Promise<void> {
    await this.db
      .updateTable("returned_task")
      .set({ conversations: "deleted" })
      .where("org_id", "=", orgId)
      .where("task_id", "=", taskId)
      .where("stage", "=", "returned")
      .execute();
  }

  public async deleteCopiesAgain({
    orgId,
    owner,
  }: Omit<ReturnedTask, "taskId">): Promise<void> {
    await this.db
      .updateTable("returned_task")
      .set({ conversations: "pending" })
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("stage", "=", "returned")
      .where("conversations", "=", "deleted")
      .execute();
  }

  public async deleteCopiesOfTasksAgain({
    orgId,
    taskIds,
  }: {
    orgId: string;
    taskIds: readonly string[];
  }): Promise<void> {
    if (taskIds.length === 0) {
      return;
    }
    await this.db
      .updateTable("returned_task")
      .set({ conversations: "pending" })
      .where("org_id", "=", orgId)
      .where("task_id", "in", taskIds)
      .where("stage", "=", "returned")
      .where("conversations", "=", "deleted")
      .execute();
  }

  public async all(): Promise<Omit<ReturnedTask, "owner">[]> {
    const rows = await this.db
      .selectFrom("returned_task")
      .select(["org_id", "task_id"])
      .execute();
    return rows.map((row) => ({ orgId: row.org_id, taskId: row.task_id }));
  }

  public async idsOf(orgId: string): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom("returned_task")
      .select("task_id")
      .where("org_id", "=", orgId)
      .execute();
    return new Set(rows.map(({ task_id: taskId }) => taskId));
  }

  public async forget(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("returned_task")
      .where("org_id", "=", orgId)
      .execute();
  }
}
