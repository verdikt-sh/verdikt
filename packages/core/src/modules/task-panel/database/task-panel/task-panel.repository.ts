import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import {
  TASK_PANEL_DB,
  type TaskPanelDb,
} from "@repo/core/modules/task-panel/database/task-panel.tables";
import type { TaskPanelRepositoryPort } from "@repo/core/modules/task-panel/database/task-panel/task-panel.repository.port";
import { TaskPanelAggregate } from "@repo/core/modules/task-panel/domain/task-panel/task-panel.aggregate";
import { TaskPanelMapper } from "@repo/core/modules/task-panel/mappers/task-panel.mapper";
import type { TaskPanelTable } from "@repo/db/sqlite/tables/task-panel.table";
import type { Selectable } from "kysely";

function isUnreadable(error: unknown): boolean {
  return (
    error instanceof VersionedJsonException ||
    error instanceof VersionedJsonFromNewerVersionException
  );
}

@Injectable()
export class TaskPanelRepository implements TaskPanelRepositoryPort {
  readonly #mapper = new TaskPanelMapper();

  public constructor(@Inject(TASK_PANEL_DB) private readonly db: TaskPanelDb) {}

  public async findAll(): Promise<TaskPanelAggregate[]> {
    const rows = await this.db
      .selectFrom("task_panel")
      .selectAll()
      .orderBy("task_id")
      .execute();
    return rows.flatMap((row) => this.readable(row));
  }

  public async getById(id: AggregateID): Promise<TaskPanelAggregate | null> {
    const row = await this.db
      .selectFrom("task_panel")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    panels: TaskPanelAggregate | readonly TaskPanelAggregate[],
  ): Promise<void> {
    const rows = (panels instanceof TaskPanelAggregate ? [panels] : panels).map(
      (panel) => this.#mapper.toPersistence(panel),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("task_panel")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .column("task_id")
            .doUpdateSet((update) => ({
              panel: update.ref("excluded.panel"),
              last_session_id: update.ref("excluded.last_session_id"),
              saved_at: update.ref("excluded.saved_at"),
              updated_at: update.ref("excluded.updated_at"),
            }))
            .where("task_panel.saved_at", "<=", (eb) =>
              eb.ref("excluded.saved_at"),
            ),
        )
        .execute();
    });
  }

  public async delete(panel: TaskPanelAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("task_panel")
          .where("task_id", "=", panel.taskId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteByTask(taskId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("task_panel")
        .where("task_id", "=", taskId)
        .execute();
    });
  }

  private readable(
    row: Selectable<TaskPanelTable>,
  ): readonly TaskPanelAggregate[] {
    try {
      return [this.#mapper.toDomain(row)];
    } catch (error) {
      if (!isUnreadable(error)) {
        throw error;
      }
      return [];
    }
  }
}
