import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { FlowRunRepositoryPort } from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunStaleException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { FlowRunUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  type FlowRef,
  OVER_RUN_STATUSES,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  FlowRunMapper,
  type StoredFlowRun,
} from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { sql } from "kysely";

const LATEST_SCAN = 5;
const IS_ROOT_WITHOUT_PARENT_INDEX = sql<boolean>`+parent_run_id is null`;

@Injectable()
export class FlowRunRepository implements FlowRunRepositoryPort {
  readonly #mapper: FlowRunMapper;

  public constructor(
    @Inject(FLOW_DB) private readonly db: FlowDb,
    stepIds: StepIdDomainService,
    references: FlowReferenceDomainService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
    private readonly secrets: FlowSecretService,
  ) {
    this.#mapper = new FlowRunMapper(stepIds, references);
  }

  public async findAll(): Promise<FlowRunAggregate[]> {
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .orderBy("started_at")
      .orderBy("id")
      .execute();
    return this.withSteps(runs);
  }

  public async unfinished(): Promise<FlowRunAggregate[]> {
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("status", "not in", OVER_RUN_STATUSES)
      .orderBy("started_at")
      .orderBy("id")
      .execute();
    return this.withSteps(runs);
  }

  public async ofTasks(
    taskIds: readonly string[],
  ): Promise<FlowRunAggregate[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("task_id", "in", taskIds)
      .where("parent_run_id", "is", null)
      .orderBy("started_at")
      .orderBy("id")
      .execute();
    return this.withSteps(runs);
  }

  public async oldestOf(
    taskIds: readonly string[],
  ): Promise<FlowRunAggregate[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .selectFrom("flow_run")
      .select(["id", "task_id"])
      .where("task_id", "in", taskIds)
      .where(IS_ROOT_WITHOUT_PARENT_INDEX)
      .orderBy("started_at")
      .orderBy("id", "desc")
      .execute();
    const roots = Map.groupBy(rows, (row) => row.task_id);
    const oldest = await this.withIds(
      [...roots.values()].flatMap(([first]) => first?.id ?? []),
    );
    for (const { taskId } of oldest) {
      roots.delete(taskId);
    }
    const later = await this.withIds(
      [...roots.values()].flatMap(([, ...rest]) => rest.map(({ id }) => id)),
    );
    const laterById = new Map(later.map((run) => [run.id, run]));
    return [
      ...oldest,
      ...[...roots.values()].flatMap((runs) =>
        runs.flatMap(({ id }) => laterById.get(id) ?? []).slice(0, 1),
      ),
    ];
  }

  public async latestOf(ref: FlowRef): Promise<FlowRunAggregate | null> {
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("flow_name", "=", ref.name)
      .where("flow_level", "=", ref.level)
      .where("flow_repo_path", "is", ref.repoPath)
      .orderBy("started_at", "desc")
      .orderBy("id", "desc")
      .limit(LATEST_SCAN)
      .execute();
    return (await this.withSteps(runs)).at(0) ?? null;
  }

  public async childrenOf(
    runIds: readonly string[],
  ): Promise<FlowRunAggregate[]> {
    if (runIds.length === 0) {
      return [];
    }
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("parent_run_id", "in", runIds)
      .orderBy("started_at")
      .orderBy("id")
      .execute();
    return this.withSteps(runs);
  }

  public async getById(id: AggregateID): Promise<FlowRunAggregate | null> {
    const runs = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("id", "=", id)
      .execute();
    return this.oneOf(runs);
  }

  public async bySessionId(
    sessionId: string,
  ): Promise<FlowRunAggregate | null> {
    return this.oneOf(await this.playedIn([sessionId]));
  }

  public bySessionIds(
    sessionIds: readonly string[],
  ): Promise<FlowRunAggregate[]> {
    return readList(sessionIds, async (asked) =>
      this.withSteps(await this.playedIn(asked)),
    );
  }

  private withIds(ids: readonly string[]): Promise<FlowRunAggregate[]> {
    return readList(ids, async (asked) =>
      this.withSteps(
        await this.db
          .selectFrom("flow_run")
          .selectAll()
          .where("id", "in", asked)
          .execute(),
      ),
    );
  }

  private playedIn(
    sessionIds: readonly string[],
  ): Promise<StoredFlowRun["run"][]> {
    return this.db
      .selectFrom("flow_run")
      .selectAll("flow_run")
      .where((eb) =>
        eb(
          "flow_run.id",
          "in",
          eb
            .selectFrom("flow_run_step")
            .select("flow_run_step.run_id")
            .where("flow_run_step.session_id", "in", sessionIds)
            .union(
              eb
                .selectFrom("flow_step_attempt")
                .select("flow_step_attempt.run_id")
                .where("flow_step_attempt.session_id", "in", sessionIds),
            ),
        ),
      )
      .orderBy("flow_run.id")
      .execute();
  }

  public async save(
    runs: FlowRunAggregate | readonly FlowRunAggregate[],
  ): Promise<void> {
    const all = runs instanceof FlowRunAggregate ? [runs] : runs;
    if (all.length === 0) {
      return;
    }
    const told = all.flatMap((run) => [
      ...run.labelsFound(),
      ...run.endsToTell(),
    ]);
    const written = await Promise.all(
      all.map(async (run) => ({
        ...(await this.hidden(run)).stored,
        takenBack: run.takenBack,
      })),
    );
    await this.db.transaction().execute(async (trx) => {
      for (const { run, steps, attempts, takenBack } of written) {
        for (const seq of takenBack) {
          await trx
            .deleteFrom("flow_run_step")
            .where("run_id", "=", run.id)
            .where("seq", "=", seq)
            .execute();
        }
        const { numInsertedOrUpdatedRows } = await trx
          .insertInto("flow_run")
          .values(run)
          .onConflict((conflict) =>
            conflict
              .column("id")
              .doUpdateSet((update) => ({
                status: update.ref("excluded.status"),
                ended_at: update.ref("excluded.ended_at"),
                paused_at: update.ref("excluded.paused_at"),
                updated_at: update.ref("excluded.updated_at"),
                version: update.ref("excluded.version"),
              }))
              .where("flow_run.version", "=", run.version - 1),
          )
          .executeTakeFirst();
        if (numInsertedOrUpdatedRows === 0n) {
          throw new FlowRunStaleException(
            "this flow run was saved since it was read",
            { metadata: { runId: run.id } },
          );
        }
        if (steps.length > 0) {
          await trx
            .insertInto("flow_run_step")
            .values([...steps])
            .onConflict((conflict) =>
              conflict.columns(["run_id", "seq"]).doUpdateSet((update) => ({
                session_id: update.ref("excluded.session_id"),
                output_json: update.ref("excluded.output_json"),
                answer_json: update.ref("excluded.answer_json"),
                notify_failed_at: update.ref("excluded.notify_failed_at"),
                budget_reached_at: update.ref("excluded.budget_reached_at"),
                failure: update.ref("excluded.failure"),
                start_commit: update.ref("excluded.start_commit"),
                merge_json: update.ref("excluded.merge_json"),
                workflow_run_id: update.ref("excluded.workflow_run_id"),
                workflow_session_id: update.ref("excluded.workflow_session_id"),
                status: update.ref("excluded.status"),
                attempt: update.ref("excluded.attempt"),
                exit_code: update.ref("excluded.exit_code"),
                signal: update.ref("excluded.signal"),
                started_at: update.ref("excluded.started_at"),
                ended_at: update.ref("excluded.ended_at"),
                skipped_at: update.ref("excluded.skipped_at"),
                skipped_to: update.ref("excluded.skipped_to"),
              })),
            )
            .execute();
        }
        if (attempts.length > 0) {
          await trx
            .insertInto("flow_step_attempt")
            .values([...attempts])
            .onConflict((conflict) =>
              conflict
                .columns(["run_id", "seq", "attempt"])
                .doUpdateSet((update) => ({
                  exit_code: update.ref("excluded.exit_code"),
                  signal: update.ref("excluded.signal"),
                  ended_at: update.ref("excluded.ended_at"),
                })),
            )
            .execute();
        }
      }
    });
    for (const run of all) {
      run.saved();
    }
    this.events.publishAll(told);
  }

  public async recordedAfter({
    id,
    count,
  }: {
    id: string;
    count: number;
  }): Promise<FlowRunAggregate[]> {
    const rows = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("id", ">", id)
      .orderBy("id")
      .limit(count)
      .execute();
    return (await this.read(rows)).map((run) => {
      if (run instanceof FlowRunUnreadableException) {
        throw run;
      }
      return run;
    });
  }

  public async saveSnapshot(run: FlowRunAggregate): Promise<void> {
    const { stored } = await this.hidden(run);
    await this.db
      .updateTable("flow_run")
      .set({ flow_snapshot: stored.run.flow_snapshot })
      .where("id", "=", run.id)
      .execute();
  }

  public async hideStoredSecrets(): Promise<void> {
    const rows = await this.db
      .selectFrom("flow_run")
      .selectAll()
      .where("flow_snapshot", "like", '%"secret":true%')
      .execute();
    for (const run of await this.withSteps(rows)) {
      const { stored, durable } = await this.hidden(run);
      if (durable) {
        await this.rewrite(stored, rows);
      }
    }
  }

  public async delete(run: FlowRunAggregate): Promise<boolean> {
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("flow_run_step")
        .where("run_id", "=", run.id)
        .execute();
      return trx
        .deleteFrom("flow_run")
        .where("id", "=", run.id)
        .executeTakeFirst();
    });
    await this.secrets.forgetRunInputs(run.id);
    return result.numDeletedRows > 0n;
  }

  private async hidden(
    run: FlowRunAggregate,
  ): Promise<{ stored: StoredFlowRun; durable: boolean }> {
    const { stored, secrets, originals } = this.#mapper.hidden(run, (values) =>
      this.secrets.runInputsMaskWith(values),
    );
    const durable = await this.secrets.keepRunInputs(run.id, {
      secrets,
      originals,
    });
    return { stored, durable };
  }

  private async rewrite(
    hidden: StoredFlowRun,
    rows: readonly StoredFlowRun["run"][],
  ): Promise<void> {
    const row = rows.find(({ id }) => id === hidden.run.id) ?? null;
    const steps = await this.db
      .selectFrom("flow_run_step")
      .select(["seq", "input_json", "output_json"])
      .where("run_id", "=", hidden.run.id)
      .execute();
    const changed = hidden.steps.filter((step) => {
      const known = steps.find(({ seq }) => seq === step.seq) ?? null;
      return (
        known === null ||
        known.input_json !== step.input_json ||
        known.output_json !== step.output_json
      );
    });
    const runChanged =
      row === null ||
      row.flow_snapshot !== hidden.run.flow_snapshot ||
      row.kept_results !== hidden.run.kept_results;
    if (!runChanged && changed.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable("flow_run")
        .set({
          flow_snapshot: hidden.run.flow_snapshot,
          kept_results: hidden.run.kept_results,
        })
        .where("id", "=", hidden.run.id)
        .execute();
      for (const step of changed) {
        await trx
          .updateTable("flow_run_step")
          .set({ input_json: step.input_json, output_json: step.output_json })
          .where("run_id", "=", hidden.run.id)
          .where("seq", "=", step.seq)
          .execute();
      }
    });
  }

  private async withSteps(
    runs: readonly StoredFlowRun["run"][],
  ): Promise<FlowRunAggregate[]> {
    const read = await this.read(runs);
    return read.filter((run): run is FlowRunAggregate => {
      if (run instanceof FlowRunUnreadableException) {
        this.logger.warn("a flow run could not be read and is left out", {
          ...run.metadata,
          err: run,
        });
        return false;
      }
      return true;
    });
  }

  private async oneOf(
    runs: readonly StoredFlowRun["run"][],
  ): Promise<FlowRunAggregate | null> {
    const [found] = await this.read(runs);
    if (found instanceof FlowRunUnreadableException) {
      throw found;
    }
    return found ?? null;
  }

  private async read(
    runs: readonly StoredFlowRun["run"][],
  ): Promise<(FlowRunAggregate | FlowRunUnreadableException)[]> {
    if (runs.length === 0) {
      return [];
    }
    const runIds = runs.map(({ id }) => id);
    const [steps, attempts] = await Promise.all([
      this.db
        .selectFrom("flow_run_step")
        .selectAll()
        .where("run_id", "in", runIds)
        .orderBy("seq")
        .execute(),
      this.db
        .selectFrom("flow_step_attempt")
        .selectAll()
        .where("run_id", "in", runIds)
        .execute(),
    ]);
    const stepsByRun = Map.groupBy(steps, ({ run_id }) => run_id);
    const attemptsByRun = Map.groupBy(attempts, ({ run_id }) => run_id);
    return Promise.all(
      runs.map(async (run) => {
        try {
          return this.#mapper.toDomain(
            {
              run,
              steps: stepsByRun.get(run.id) ?? [],
              attempts: attemptsByRun.get(run.id) ?? [],
            },
            (await this.secrets.runInputsOf(run.id))?.originals ?? {},
          );
        } catch (error) {
          if (error instanceof FlowRunUnreadableException) {
            return error;
          }
          throw error;
        }
      }),
    );
  }
}
