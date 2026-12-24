import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { ScriptRunRepositoryPort } from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import {
  SCRIPT_DB,
  type ScriptDb,
} from "@repo/core/modules/script/database/script.tables";
import { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptRunMapper } from "@repo/core/modules/script/mappers/script-run.mapper";

@Injectable()
export class ScriptRunRepository implements ScriptRunRepositoryPort {
  readonly #mapper = new ScriptRunMapper();

  public constructor(@Inject(SCRIPT_DB) private readonly db: ScriptDb) {}

  public async findAll(): Promise<ScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("script_run")
      .selectAll()
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findWaiting(): Promise<ScriptRunAggregate[]> {
    return this.findIn("waiting");
  }

  public async findRunning(): Promise<ScriptRunAggregate[]> {
    return this.findIn("running");
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<ScriptRunAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.db
        .selectFrom("script_run")
        .selectAll()
        .where("id", "in", asked)
        .execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<ScriptRunAggregate | null> {
    const row = await this.db
      .selectFrom("script_run")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    runs: ScriptRunAggregate | readonly ScriptRunAggregate[],
  ): Promise<void> {
    const rows = (runs instanceof ScriptRunAggregate ? [runs] : runs).map(
      (run) => this.#mapper.toPersistence(run),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("script_run")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            status: update.ref("excluded.status"),
            failure: update.ref("excluded.failure"),
            exit_code: update.ref("excluded.exit_code"),
            signal: update.ref("excluded.signal"),
            fingerprint: update.ref("excluded.fingerprint"),
            started_at: update.ref("excluded.started_at"),
            ended_at: update.ref("excluded.ended_at"),
            path_seen: update.ref("excluded.path_seen"),
            log: update.ref("excluded.log"),
            updated_at: update.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  private async findIn(
    status: "waiting" | "running",
  ): Promise<ScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("script_run")
      .selectAll()
      .where("status", "=", status)
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async stillRuns(id: AggregateID, at: Date): Promise<void> {
    await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .updateTable("script_run")
          .set({ updated_at: at })
          .where("id", "=", id)
          .where("status", "=", "running")
          .execute(),
      );
  }

  public async delete(run: ScriptRunAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("script_run")
          .where("id", "=", run.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
