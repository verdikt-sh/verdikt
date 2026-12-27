import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import type {
  AutomationRepositoryPort,
  InsertDueInput,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import { AutomationMapper } from "@repo/core/modules/automation/mappers/automation.mapper";
import { OccurrenceMapper } from "@repo/core/modules/automation/mappers/occurrence.mapper";

@Injectable()
export class AutomationRepository implements AutomationRepositoryPort {
  readonly #mapper = new AutomationMapper();
  readonly #occurrences = new OccurrenceMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
  ) {}

  public async findAll(): Promise<AutomationAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfRepo(repoId: string): Promise<AutomationAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("repo_id", "=", repoId)
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findEnabled(): Promise<AutomationAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("enabled", "=", true)
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async saveCheckedUntil(
    automations: readonly AutomationAggregate[],
    at: Date,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const { id, updatedAt } of automations) {
        await trx
          .updateTable("automation")
          .set({ checked_until: at })
          .where("id", "=", id)
          .where("updated_at", "=", updatedAt)
          .execute();
      }
    });
  }

  public async insertDue(
    automation: AutomationAggregate,
    { occurrences, checkedUntil }: InsertDueInput,
  ): Promise<boolean> {
    const rows = occurrences.map((occurrence) =>
      this.#occurrences.toPersistence(occurrence),
    );
    let kept = false;
    await this.db.transaction().execute(async (trx) => {
      const { numUpdatedRows } = await trx
        .updateTable("automation")
        .set({ checked_until: checkedUntil })
        .where("id", "=", automation.id)
        .where("updated_at", "=", automation.updatedAt)
        .where("enabled", "=", true)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      kept = numUpdatedRows > 0n;
      if (kept) {
        await trx.insertInto("automation_occurrence").values(rows).execute();
      }
    });
    return kept;
  }

  public async getById(id: AggregateID): Promise<AutomationAggregate | null> {
    const row = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    automations: AutomationAggregate | readonly AutomationAggregate[],
  ): Promise<void> {
    const rows = (
      automations instanceof AutomationAggregate ? [automations] : automations
    ).map((automation) => this.#mapper.toPersistence(automation));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("automation")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            org_id: update.ref("excluded.org_id"),
            owner: update.ref("excluded.owner"),
            name: update.ref("excluded.name"),
            flow_level: update.ref("excluded.flow_level"),
            flow_name: update.ref("excluded.flow_name"),
            repo_id: update.ref("excluded.repo_id"),
            repo_name: update.ref("excluded.repo_name"),
            repo_remote: update.ref("excluded.repo_remote"),
            launch_text: update.ref("excluded.launch_text"),
            inputs: update.ref("excluded.inputs"),
            cron: update.ref("excluded.cron"),
            enabled: update.ref("excluded.enabled"),
            checked_until: update.ref("excluded.checked_until"),
            paused_reason: update.ref("excluded.paused_reason"),
            paused_inputs: update.ref("excluded.paused_inputs"),
            paused_problem: update.ref("excluded.paused_problem"),
            updated_at: update.ref("excluded.updated_at"),
            deleted_at: update.ref("excluded.deleted_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(automation: AutomationAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("automation")
          .where("id", "=", automation.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
