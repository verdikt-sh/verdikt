import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  AUTOMATION_DB,
  type AutomationDb,
} from "@repo/core/modules/automation/database/automation.tables";
import type {
  AutomationRepositoryPort,
  InsertDueInput,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import { AutomationSavedEvent } from "@repo/core/modules/automation/domain/automation/automation-saved.event";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import {
  AutomationMapper,
  COPIED_KEYS,
} from "@repo/core/modules/automation/mappers/automation.mapper";
import { OccurrenceMapper } from "@repo/core/modules/automation/mappers/occurrence.mapper";
import type {
  InsertQueryBuilder,
  InsertResult,
  Kysely,
  Selectable,
} from "kysely";

type AutomationTables =
  AutomationDb extends Kysely<infer Tables> ? Tables : never;

type AutomationRow = Selectable<AutomationTables["automation"]>;

const STAMPS: ReadonlySet<string> = new Set([
  "id",
  "created_at",
  "updated_at",
  "deleted_at",
]);

const SHARED_KEYS = [
  "org_id",
  "owner",
  ...COPIED_KEYS.filter((key) => !STAMPS.has(key)),
] as const;

function isSharedAlike(one: AutomationRow, other: AutomationRow): boolean {
  return (
    one.deleted_at?.getTime() === other.deleted_at?.getTime() &&
    SHARED_KEYS.every((key) => one[key] === other[key])
  );
}

function queued(ids: readonly string[]) {
  return (
    insert: InsertQueryBuilder<
      AutomationTables,
      "automation_outbox",
      InsertResult
    >,
  ) =>
    insert
      .columns(["org_id", "automation_id", "revision"])
      .expression((builder) =>
        builder
          .selectFrom("automation")
          .innerJoin(
            "automation_outbox_target",
            "automation_outbox_target.org_id",
            "automation.org_id",
          )
          .select([
            "automation.org_id",
            "automation.id",
            builder.lit(1).as("revision"),
          ])
          .where("automation.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "automation_id"]).doUpdateSet((update) => ({
          revision: update("automation_outbox.revision", "+", 1),
        })),
      )
      .returning("org_id");
}

function written(rows: readonly AutomationRow[]) {
  return (
    insert: InsertQueryBuilder<AutomationTables, "automation", InsertResult>,
  ) =>
    insert.values(rows).onConflict((conflict) =>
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
        agent: update.ref("excluded.agent"),
        cron: update.ref("excluded.cron"),
        trigger: update.ref("excluded.trigger"),
        enabled: update.ref("excluded.enabled"),
        device_id: update.ref("excluded.device_id"),
        take_overs: update.ref("excluded.take_overs"),
        checked_until: update.ref("excluded.checked_until"),
        paused_reason: update.ref("excluded.paused_reason"),
        paused_inputs: update.ref("excluded.paused_inputs"),
        paused_problem: update.ref("excluded.paused_problem"),
        updated_at: update.ref("excluded.updated_at"),
        deleted_at: update.ref("excluded.deleted_at"),
      })),
    );
}

@Injectable()
export class AutomationRepository implements AutomationRepositoryPort {
  readonly #mapper = new AutomationMapper();
  readonly #occurrences = new OccurrenceMapper();

  public constructor(
    @Inject(AUTOMATION_DB) private readonly db: AutomationDb,
    private readonly events: EventBus,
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

  public async findFollowed(): Promise<AutomationAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("enabled", "=", true)
      .where("device_id", "is", null)
      .where("trigger", "is", null)
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfOrganisation(
    orgId: string,
  ): Promise<AutomationAggregate[]> {
    const rows = await this.db
      .selectFrom("automation")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async isWaiting(id: string): Promise<boolean> {
    const entry = await this.db
      .selectFrom("automation_outbox")
      .select("automation_id")
      .where("automation_id", "=", id)
      .executeTakeFirst();
    return entry !== undefined;
  }

  public async startWaiting(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const opened = await trx
        .insertInto("automation_outbox_target")
        .values({ org_id: orgId })
        .onConflict((conflict) => conflict.column("org_id").doNothing())
        .returning("org_id")
        .executeTakeFirst();
      if (opened === undefined) {
        return;
      }
      await trx
        .insertInto("automation_outbox")
        .columns(["org_id", "automation_id", "revision"])
        .expression((builder) =>
          builder
            .selectFrom("automation")
            .select([
              "automation.org_id",
              "automation.id",
              builder.lit(1).as("revision"),
            ])
            .where("automation.org_id", "=", orgId)
            .where("automation.deleted_at", "is", null),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "automation_id"]).doNothing(),
        )
        .execute();
    });
  }

  public async forgetWaiting(orgId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const table of [
        "automation_outbox",
        "automation_outbox_target",
      ] as const) {
        await trx.deleteFrom(table).where("org_id", "=", orgId).execute();
      }
    });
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
        .where("device_id", "is", null)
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
    let entries: { org_id: string }[] = [];
    await this.db.transaction().execute(async (trx) => {
      const before = await trx
        .selectFrom("automation")
        .selectAll()
        .where(
          "id",
          "in",
          rows.map(({ id }) => id),
        )
        .execute();
      const kept = new Map(before.map((row) => [row.id, row]));
      const changed = rows
        .filter((row) => {
          const known = kept.get(row.id);
          return known === undefined || !isSharedAlike(known, row);
        })
        .map(({ id }) => id);
      await trx.insertInto("automation").$call(written(rows)).execute();
      if (changed.length > 0) {
        entries = await trx
          .insertInto("automation_outbox")
          .$call(queued(changed))
          .execute();
      }
    });
    for (const orgId of new Set(entries.map((entry) => entry.org_id))) {
      this.events.publish(new AutomationSavedEvent(orgId));
    }
  }

  public async saveReceived(automation: AutomationAggregate): Promise<void> {
    const row = this.#mapper.toPersistence(automation);
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("automation")
        .$call(written([row]))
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
