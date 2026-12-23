import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  SCRIPT_DB,
  type ScriptDb,
} from "@repo/core/modules/script/database/script.tables";
import type {
  StepAttemptInput,
  StepScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import { StepScriptRunAggregate } from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import { stepScriptRunKeyOf } from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";
import { StepScriptRunMapper } from "@repo/core/modules/script/mappers/step-script-run.mapper";

@Injectable()
export class StepScriptRunRepository implements StepScriptRunRepositoryPort {
  readonly #mapper = new StepScriptRunMapper();

  public constructor(@Inject(SCRIPT_DB) private readonly db: ScriptDb) {}

  public async findAll(): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .orderBy("run_id")
      .orderBy("seq")
      .orderBy("attempt")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findRunning(): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("status", "=", "running")
      .orderBy("run_id")
      .orderBy("seq")
      .orderBy("attempt")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async ofRun(runId: string): Promise<StepScriptRunAggregate[]> {
    const rows = await this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("run_id", "=", runId)
      .orderBy("seq")
      .orderBy("attempt")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async ofStep({
    runId,
    seq,
    attempt,
  }: StepAttemptInput): Promise<StepScriptRunAggregate | null> {
    const ofStep = this.db
      .selectFrom("step_script_run")
      .selectAll()
      .where("run_id", "=", runId)
      .where("seq", "=", seq);
    const row = await (
      attempt === null
        ? ofStep.orderBy("attempt", "desc")
        : ofStep.where("attempt", "=", attempt)
    ).executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public getById(id: AggregateID): Promise<StepScriptRunAggregate | null> {
    return this.ofStep(stepScriptRunKeyOf(id));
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
          conflict
            .columns(["run_id", "seq", "attempt"])
            .doUpdateSet((update) => ({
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
              updated_at: update.ref("excluded.updated_at"),
            })),
        )
        .execute();
    });
  }

  public async stillRuns(id: AggregateID, at: Date): Promise<void> {
    const { runId, seq, attempt } = stepScriptRunKeyOf(id);
    await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .updateTable("step_script_run")
          .set({ updated_at: at })
          .where("run_id", "=", runId)
          .where("seq", "=", seq)
          .where("attempt", "=", attempt)
          .where("status", "=", "running")
          .execute(),
      );
  }

  public async delete(run: StepScriptRunAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("step_script_run")
          .where("run_id", "=", run.runId)
          .where("seq", "=", run.seq)
          .where("attempt", "=", run.attempt)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
