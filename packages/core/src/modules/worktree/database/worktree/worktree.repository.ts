import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  WORKTREE_DB,
  type WorktreeDb,
} from "@repo/core/modules/worktree/database/worktree.tables";
import type { WorktreeRepositoryPort } from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { WorktreeMapper } from "@repo/core/modules/worktree/mappers/worktree.mapper";

@Injectable()
export class WorktreeRepository implements WorktreeRepositoryPort {
  readonly #mapper = new WorktreeMapper();

  public constructor(@Inject(WORKTREE_DB) private readonly db: WorktreeDb) {}

  public async findAll(): Promise<WorktreeAggregate[]> {
    const rows = await this.db
      .selectFrom("worktree")
      .selectAll()
      .orderBy("task_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<WorktreeAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("worktree")
        .selectAll()
        .where("task_id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findCreating(): Promise<WorktreeAggregate[]> {
    const rows = await this.db
      .selectFrom("worktree")
      .selectAll()
      .where("status", "=", "creating")
      .orderBy("task_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<WorktreeAggregate | null> {
    const row = await this.db
      .selectFrom("worktree")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    worktrees: WorktreeAggregate | readonly WorktreeAggregate[],
  ): Promise<void> {
    const rows = (
      worktrees instanceof WorktreeAggregate ? [worktrees] : worktrees
    ).map((worktree) => this.#mapper.toPersistence(worktree));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("worktree")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("task_id").doUpdateSet((update) => ({
            repo_id: update.ref("excluded.repo_id"),
            path: update.ref("excluded.path"),
            branch: update.ref("excluded.branch"),
            detached_commit: update.ref("excluded.detached_commit"),
            kind: update.ref("excluded.kind"),
            status: update.ref("excluded.status"),
            failure: update.ref("excluded.failure"),
            start_ref: update.ref("excluded.start_ref"),
            launch_note: update.ref("excluded.launch_note"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(worktree: WorktreeAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("worktree")
          .where("task_id", "=", worktree.taskId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
