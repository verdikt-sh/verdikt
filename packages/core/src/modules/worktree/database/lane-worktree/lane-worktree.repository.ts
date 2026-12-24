import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LaneWorktreeRepositoryPort } from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import {
  WORKTREE_DB,
  type WorktreeDb,
} from "@repo/core/modules/worktree/database/worktree.tables";
import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import { LaneWorktreeMapper } from "@repo/core/modules/worktree/mappers/lane-worktree.mapper";

@Injectable()
export class LaneWorktreeRepository implements LaneWorktreeRepositoryPort {
  readonly #mapper = new LaneWorktreeMapper();

  public constructor(@Inject(WORKTREE_DB) private readonly db: WorktreeDb) {}

  public async findAll(): Promise<LaneWorktreeAggregate[]> {
    const rows = await this.db
      .selectFrom("lane_worktree")
      .selectAll()
      .orderBy("run_id")
      .orderBy("seq")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public ofTask(taskId: string): Promise<LaneWorktreeAggregate[]> {
    return this.ofTasks([taskId]);
  }

  public async ofTasks(
    taskIds: readonly string[],
  ): Promise<LaneWorktreeAggregate[]> {
    const rows = await readList(taskIds, (asked) =>
      this.db
        .selectFrom("lane_worktree")
        .selectAll()
        .where("task_id", "in", asked)
        .orderBy("run_id")
        .orderBy("seq")
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<LaneWorktreeAggregate | null> {
    const row =
      (await this.db
        .selectFrom("lane_worktree")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst()) ?? null;
    return row === null ? null : this.#mapper.toDomain(row);
  }

  public async save(
    lanes: LaneWorktreeAggregate | readonly LaneWorktreeAggregate[],
  ): Promise<void> {
    const rows = (lanes instanceof LaneWorktreeAggregate ? [lanes] : lanes).map(
      (lane) => this.#mapper.toPersistence(lane),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("lane_worktree")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            status: update.ref("excluded.status"),
            failure: update.ref("excluded.failure"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(lane: LaneWorktreeAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("lane_worktree")
          .where("id", "=", lane.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
