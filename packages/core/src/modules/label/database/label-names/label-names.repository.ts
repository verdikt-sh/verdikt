import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { LabelNamesRepositoryPort } from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_DB,
  type LabelDb,
  type LabelTables,
} from "@repo/core/modules/label/database/label.tables";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelsSavedEvent } from "@repo/core/modules/label/domain/label-set/labels-saved.event";
import {
  type LabelNameRow,
  LabelNamesMapper,
} from "@repo/core/modules/label/mappers/label-names.mapper";
import type { InsertQueryBuilder, InsertResult } from "kysely";

function written(rows: readonly LabelNameRow[]) {
  return (
    insert: InsertQueryBuilder<LabelTables, "known_label_name", InsertResult>,
  ) =>
    insert.values(rows).onConflict((conflict) =>
      conflict.column("id").doUpdateSet((update) => ({
        key: update.ref("excluded.key"),
        value: update.ref("excluded.value"),
        to_key: update.ref("excluded.to_key"),
        to_value: update.ref("excluded.to_value"),
        hidden_before: update.ref("excluded.hidden_before"),
        set_by: update.ref("excluded.set_by"),
        updated_at: update.ref("excluded.updated_at"),
        deleted_at: update.ref("excluded.deleted_at"),
      })),
    );
}

@Injectable()
export class LabelNamesRepository implements LabelNamesRepositoryPort {
  readonly #mapper = new LabelNamesMapper();

  public constructor(
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly events: EventBus,
  ) {}

  public async findAll(): Promise<LabelNamesAggregate[]> {
    return this.namesOf(
      await this.db.selectFrom("known_label_name").selectAll().execute(),
    );
  }

  public async getById(
    orgId: AggregateID,
  ): Promise<LabelNamesAggregate | null> {
    const [names] = await this.findByIds([orgId]);
    return names ?? null;
  }

  public async findByIds(
    orgIds: Iterable<AggregateID>,
  ): Promise<LabelNamesAggregate[]> {
    return this.namesOf(
      await readList(orgIds, (asked) =>
        this.db
          .selectFrom("known_label_name")
          .selectAll()
          .where("org_id", "in", asked)
          .execute(),
      ),
    );
  }

  public async save(
    names: LabelNamesAggregate | readonly LabelNamesAggregate[],
  ): Promise<void> {
    const saved = names instanceof LabelNamesAggregate ? [names] : names;
    const rows = saved.flatMap((one) => [
      ...this.#mapper.toPersistence(one).names,
    ]);
    if (rows.length === 0) {
      return;
    }
    const queued = await this.db.transaction().execute(async (trx) => {
      await trx.insertInto("known_label_name").$call(written(rows)).execute();
      return trx
        .insertInto("known_label_name_outbox")
        .columns(["org_id", "name_id", "revision"])
        .expression((builder) =>
          builder
            .selectFrom("known_label_name")
            .innerJoin(
              "label_outbox_target",
              "label_outbox_target.org_id",
              "known_label_name.org_id",
            )
            .select([
              "known_label_name.org_id",
              "known_label_name.id",
              builder.lit(1).as("revision"),
            ])
            .where(
              "known_label_name.id",
              "in",
              rows.map(({ id }) => id),
            ),
        )
        .onConflict((conflict) =>
          conflict.columns(["org_id", "name_id"]).doUpdateSet((update) => ({
            revision: update("known_label_name_outbox.revision", "+", 1),
          })),
        )
        .returning("org_id")
        .execute();
    });
    for (const orgId of new Set(queued.map((row) => row.org_id))) {
      this.events.publish(new LabelsSavedEvent(orgId));
    }
  }

  public async saveReceived(names: LabelNamesAggregate): Promise<void> {
    const { orgId, names: rows } = this.#mapper.toPersistence(names);
    const waiting = new Set(
      (
        await this.db
          .selectFrom("known_label_name_outbox")
          .select("name_id")
          .where("org_id", "=", orgId)
          .execute()
      ).map(({ name_id: id }) => id),
    );
    const received = rows.filter(({ id }) => !waiting.has(id));
    if (received.length === 0) {
      return;
    }
    await this.db
      .transaction()
      .execute((trx) =>
        trx.insertInto("known_label_name").$call(written(received)).execute(),
      );
  }

  public async delete({ orgId }: LabelNamesAggregate): Promise<boolean> {
    const result = await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("known_label_name_outbox")
        .where("org_id", "=", orgId)
        .execute();
      return trx
        .deleteFrom("known_label_name")
        .where("org_id", "=", orgId)
        .executeTakeFirst();
    });
    return result.numDeletedRows > 0n;
  }

  private namesOf(rows: readonly LabelNameRow[]): LabelNamesAggregate[] {
    return [...Map.groupBy(rows, ({ org_id: orgId }) => orgId)].map(
      ([orgId, names]) => this.#mapper.toDomain({ orgId, names }),
    );
  }
}
