import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  SCRIPT_DB,
  type ScriptDb,
} from "@repo/core/modules/script/database/script.tables";
import type { StepScriptRunRepositoryPort } from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import { StepScriptRunAggregate } from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import { StepScriptRunMapper } from "@repo/core/modules/script/mappers/step-script-run.mapper";

@Injectable()
export class StepScriptRunRepository implements StepScriptRunRepositoryPort {
  readonly #mapper = new StepScriptRunMapper();

  public constructor(@Inject(SCRIPT_DB) private readonly db: ScriptDb) {}

  public async findAll(): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findRunning(): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("status", "=", "running")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async ofRun(runId: string): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("run_id", "=", runId)
      .orderBy("seq")
      .orderBy("round")
      .execute();
    const last = new Map(rows.map((row) => [row.seq, row]));
    return [...last.values()].map((row) => this.#mapper.toDomain(row));
  }

  public async lastOf({
    runId,
    seq,
  }: {
    runId: string;
    seq: number;
  }): Promise<StepScriptRunAggregate | null> {
    const row = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("run_id", "=", runId)
      .where("seq", "=", seq)
      .orderBy("round", "desc")
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async getById(
    id: AggregateID,
  ): Promise<StepScriptRunAggregate | null> {
    const row = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    runs: StepScriptRunAggregate | readonly StepScriptRunAggregate[],
  ): Promise<void> {
    const rows = (runs instanceof StepScriptRunAggregate ? [runs] : runs).map(
      (run) => this.#mapper.toPersistence(run),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("step_script_run")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            status: update.ref("excluded.status"),
            ending: update.ref("excluded.ending"),
            exit_code: update.ref("excluded.exit_code"),
            signal: update.ref("excluded.signal"),
            path_seen: update.ref("excluded.path_seen"),
            missing_command: update.ref("excluded.missing_command"),
            log: update.ref("excluded.log"),
            diff: update.ref("excluded.diff"),
            started_at: update.ref("excluded.started_at"),
            ended_at: update.ref("excluded.ended_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(run: StepScriptRunAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("step_script_run")
          .where("id", "=", run.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
