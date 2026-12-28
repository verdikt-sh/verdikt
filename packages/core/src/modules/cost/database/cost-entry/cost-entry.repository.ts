import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type {
  CostEntryRepositoryPort,
  CostRecording,
  CostSettling,
  CostsTakenBack,
} from "@repo/core/modules/cost/database/cost-entry/cost-entry.repository.port";
import { forgetQueued } from "@repo/core/modules/cost/database/cost-forget.tables";
import {
  SLOT_COLUMNS,
  countedInQueue,
  slotsIn,
  slotsQueued,
  type SlotsWhere,
} from "@repo/core/modules/cost/database/cost-slot.tables";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import type { LeftConversation } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type {
  CostOwner,
  CostSpace,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import {
  CostEntryMapper,
  entryRowOf,
  placeRowOf,
} from "@repo/core/modules/cost/mappers/cost-entry.mapper";
import {
  gapIdOf,
  gapRowOf,
  leftRowOf,
} from "@repo/core/modules/cost/mappers/cost-gap.mapper";

const ROWS_AT_ONCE = 200;

interface CostMove extends Omit<CostsTakenBack, "orgId"> {
  from: string | null;
}

function spaceRowOf({ orgId, countedSince }: CostSpace) {
  return { org_id: orgId, counted_since: countedSince };
}

function inBatches<Item>(rows: readonly Item[]): Item[][] {
  return Array.from(
    { length: Math.ceil(rows.length / ROWS_AT_ONCE) },
    (_, at) => rows.slice(at * ROWS_AT_ONCE, (at + 1) * ROWS_AT_ONCE),
  );
}

@Injectable()
export class CostEntryRepository implements CostEntryRepositoryPort {
  readonly #mapper = new CostEntryMapper();

  public constructor(@Inject(COST_DB) private readonly db: CostDb) {}

  public async findAll(): Promise<CostEntryAggregate[]> {
    const rows = await this.placed()
      .orderBy("cost_entry.at")
      .orderBy("cost_entry.id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<CostEntryAggregate | null> {
    const [entry = null] = await this.findByIds([id]);
    return entry;
  }

  public async findByIds(
    ids: readonly AggregateID[],
  ): Promise<CostEntryAggregate[]> {
    const rows = await readList(ids, (asked) =>
      this.placed().where("cost_entry.id", "in", asked).execute(),
    );
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findUnpriced({
    after,
    limit,
  }: {
    after: AggregateID;
    limit: number;
  }): Promise<CostEntryAggregate[]> {
    const rows = await this.placed()
      .where("cost_entry.usd_nanos", "is", null)
      .where("cost_entry.id", ">", after)
      .orderBy("cost_entry.id")
      .limit(limit)
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    entries: CostEntryAggregate | readonly CostEntryAggregate[],
  ): Promise<void> {
    await this.record({
      entries: entries instanceof CostEntryAggregate ? [entries] : entries,
      spaces: [],
      reads: [],
    });
  }

  public async record({
    entries,
    spaces,
    reads,
  }: CostRecording): Promise<void> {
    const batches = inBatches(
      entries.map((entry) => this.#mapper.toPersistence(entry)),
    );
    await this.db.transaction().execute(async (trx) => {
      if (spaces.length > 0) {
        await trx
          .insertInto("cost_space")
          .values(spaces.map(spaceRowOf))
          .onConflict((conflict) => conflict.column("org_id").doNothing())
          .execute();
      }
      for (const rows of batches) {
        const places = await trx
          .insertInto("cost_place")
          .values([
            ...new Map(rows.map((row) => [row.key, placeRowOf(row)])).values(),
          ])
          .onConflict((conflict) =>
            conflict.column("key").doUpdateSet((update) => ({
              key: update.ref("excluded.key"),
            })),
          )
          .returning(["id", "key"])
          .execute();
        const idOf = new Map(places.map(({ key, id }) => [key, id]));
        const placeIds = places.map(({ id }) => id);
        const slotsAt = [...new Set(rows.map(({ slot_at }) => slot_at))];
        await trx
          .insertInto("cost_entry")
          .values(
            rows.flatMap((row) => {
              const placeId = idOf.get(row.key);
              return placeId === undefined ? [] : [entryRowOf(row, placeId)];
            }),
          )
          .onConflict((conflict) =>
            conflict.column("id").doUpdateSet((update) => ({
              input_tokens: update.ref("excluded.input_tokens"),
              cache_read_tokens: update.ref("excluded.cache_read_tokens"),
              cache_write_short_tokens: update.ref(
                "excluded.cache_write_short_tokens",
              ),
              cache_write_long_tokens: update.ref(
                "excluded.cache_write_long_tokens",
              ),
              output_tokens: update.ref("excluded.output_tokens"),
              web_searches: update.ref("excluded.web_searches"),
              prompt_tokens: update.ref("excluded.prompt_tokens"),
              usd_nanos: update.ref("excluded.usd_nanos"),
            })),
          )
          .execute();
        await trx
          .insertInto("cost_slot")
          .columns(SLOT_COLUMNS)
          .expression((eb) => slotsIn(eb, { placeIds, slotsAt }))
          .onConflict((conflict) =>
            conflict.columns(["place_id", "slot_at"]).doUpdateSet((update) => ({
              input_tokens: update.ref("excluded.input_tokens"),
              cache_read_tokens: update.ref("excluded.cache_read_tokens"),
              cache_write_short_tokens: update.ref(
                "excluded.cache_write_short_tokens",
              ),
              cache_write_long_tokens: update.ref(
                "excluded.cache_write_long_tokens",
              ),
              output_tokens: update.ref("excluded.output_tokens"),
              web_searches: update.ref("excluded.web_searches"),
              replies: update.ref("excluded.replies"),
              usd_nanos: update.ref("excluded.usd_nanos"),
              unpriced_replies: update.ref("excluded.unpriced_replies"),
            })),
          )
          .execute();
        const grown: SlotsWhere = (eb) =>
          eb.and([
            eb("cost_slot.place_id", "in", placeIds),
            eb("cost_slot.slot_at", "in", slotsAt),
          ]);
        await trx
          .updateTable("cost_slot")
          .$call(countedInQueue(grown))
          .execute();
        await trx
          .insertInto("cost_slot_outbox")
          .$call(slotsQueued(grown))
          .execute();
      }
      if (reads.length > 0) {
        await trx
          .insertInto("cost_cursor")
          .values(
            reads.map(({ conversationFile, cursor, at }) => ({
              conversation_file: conversationFile,
              cursor_json: cursor,
              read_at: at,
              settled: false,
            })),
          )
          .onConflict((conflict) =>
            conflict.column("conversation_file").doUpdateSet((update) => ({
              cursor_json: update.ref("excluded.cursor_json"),
              read_at: update.ref("excluded.read_at"),
              settled: update.ref("excluded.settled"),
            })),
          )
          .execute();
      }
    });
  }

  public async settle({
    at,
    read,
    spaces,
    gaps,
    closed,
  }: CostSettling): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      if (spaces.length > 0) {
        await trx
          .insertInto("cost_space")
          .values(spaces.map(spaceRowOf))
          .onConflict((conflict) => conflict.column("org_id").doNothing())
          .execute();
      }
      for (const filled of inBatches(closed)) {
        await trx
          .deleteFrom("cost_gap")
          .where("id", "in", filled.map(gapIdOf))
          .execute();
        await trx
          .deleteFrom("cost_left_conversation")
          .where("id", "in", filled.map(gapIdOf))
          .where("left_at", "<", at)
          .execute();
      }
      for (const opened of inBatches(gaps)) {
        await trx
          .insertInto("cost_gap")
          .values(opened.map(gapRowOf))
          .onConflict((conflict) =>
            conflict.column("id").doUpdateSet((update) => ({
              conversation_file: update.ref("excluded.conversation_file"),
              agent_version: update.ref("excluded.agent_version"),
              reason: update.ref("excluded.reason"),
              missing: update.ref("excluded.missing"),
              from_at: update.ref("excluded.from_at"),
              to_at: update.ref("excluded.to_at"),
            })),
          )
          .execute();
      }
      for (const files of inBatches(read)) {
        await trx
          .updateTable("cost_cursor")
          .set({ read_at: at, settled: true })
          .where("conversation_file", "in", files)
          .execute();
      }
    });
  }

  public async noteLeft(left: LeftConversation): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("cost_left_conversation")
        .values(leftRowOf(left))
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((update) => ({
            conversation_file: update.ref("excluded.conversation_file"),
            left_at: update.ref("excluded.left_at"),
          })),
        )
        .execute();
    });
  }

  public moveTask(taskId: string, to: CostOwner): Promise<void> {
    return this.move({ taskIds: [taskId], from: null, to });
  }

  public takeBack({ orgId, taskIds, to }: CostsTakenBack): Promise<void> {
    return this.move({ taskIds, from: orgId, to });
  }

  public async leaveOrganisation(orgId: string, to: CostOwner): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const left = await trx
        .deleteFrom("cost_space")
        .where("org_id", "=", orgId)
        .returning("counted_since")
        .executeTakeFirst();
      const places = trx
        .selectFrom("cost_place")
        .select("id")
        .where("org_id", "=", orgId);
      await trx
        .deleteFrom("cost_slot_outbox")
        .where("place_id", "in", places)
        .execute();
      await trx
        .deleteFrom("cost_slot")
        .where("place_id", "in", places.where("received", "=", true))
        .execute();
      for (const table of ["cost_place", "cost_gap"] as const) {
        await trx
          .deleteFrom(table)
          .where("org_id", "=", orgId)
          .where("received", "=", true)
          .execute();
        await trx
          .updateTable(table)
          .set({ org_id: to.orgId, member_id: to.memberId })
          .where("org_id", "=", orgId)
          .execute();
      }
      for (const table of [
        "cost_exchange",
        "cost_forget_outbox",
        "cost_session",
        "cost_session_sent",
      ] as const) {
        await trx.deleteFrom(table).where("org_id", "=", orgId).execute();
      }
      if (left !== undefined) {
        await trx
          .insertInto("cost_space")
          .values({ org_id: to.orgId, counted_since: left.counted_since })
          .onConflict((conflict) => conflict.column("org_id").doNothing())
          .execute();
      }
    });
  }

  public async delete(entry: CostEntryAggregate): Promise<boolean> {
    let deleted = false;
    await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .deleteFrom("cost_entry")
        .where("id", "=", entry.id)
        .returning(["place_id", "slot_at"])
        .executeTakeFirst();
      if (row === undefined) {
        return;
      }
      await trx
        .deleteFrom("cost_slot")
        .where("place_id", "=", row.place_id)
        .where("slot_at", "=", row.slot_at)
        .execute();
      await trx
        .insertInto("cost_slot")
        .columns(SLOT_COLUMNS)
        .expression((eb) =>
          slotsIn(eb, { placeIds: [row.place_id], slotsAt: [row.slot_at] }),
        )
        .execute();
      deleted = true;
    });
    return deleted;
  }

  private placed() {
    return this.db
      .selectFrom("cost_entry")
      .innerJoin("cost_place", "cost_place.id", "cost_entry.place_id")
      .select([
        "cost_entry.id",
        "cost_entry.slot_at",
        "cost_entry.at",
        "cost_entry.input_tokens",
        "cost_entry.cache_read_tokens",
        "cost_entry.cache_write_short_tokens",
        "cost_entry.cache_write_long_tokens",
        "cost_entry.output_tokens",
        "cost_entry.web_searches",
        "cost_entry.prompt_tokens",
        "cost_entry.speed",
        "cost_entry.region",
        "cost_entry.subagent",
        "cost_entry.usd_nanos",
        "cost_place.key",
        "cost_place.org_id",
        "cost_place.member_id",
        "cost_place.task_id",
        "cost_place.session_id",
        "cost_place.run_id",
        "cost_place.step_seq",
        "cost_place.attempt",
        "cost_place.flow",
        "cost_place.flow_personal",
        "cost_place.step",
        "cost_place.skill",
        "cost_place.skill_personal",
        "cost_place.agent",
        "cost_place.model",
      ]);
  }

  private async move({ taskIds, from, to }: CostMove): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const held = await trx
        .selectFrom("cost_place")
        .select(["org_id", "task_id"])
        .where("task_id", "in", taskIds)
        .where("received", "=", false)
        .union(
          trx
            .selectFrom("cost_gap")
            .select(["org_id", "task_id"])
            .where("task_id", "in", taskIds)
            .where("received", "=", false),
        )
        .union(
          trx
            .selectFrom("cost_session_sent")
            .select(["org_id", "task_id"])
            .where("task_id", "in", taskIds),
        )
        .execute();
      const moved = held.filter((row) => (from ?? row.org_id) === row.org_id);
      const orgIds = [...new Set(moved.map(({ org_id }) => org_id))];
      if (orgIds.length === 0) {
        return;
      }
      const left = await trx
        .selectFrom("cost_space")
        .select("counted_since")
        .where("org_id", "in", orgIds)
        .orderBy("counted_since")
        .executeTakeFirst();
      for (const row of from === null ? moved : []) {
        if (row.org_id !== to.orgId) {
          await trx
            .insertInto("cost_forget_outbox")
            .$call(forgetQueued(row))
            .execute();
        }
      }
      await trx
        .deleteFrom("cost_session_sent")
        .where("task_id", "in", taskIds)
        .where("org_id", "in", orgIds)
        .where("org_id", "!=", to.orgId)
        .execute();
      await trx
        .deleteFrom("cost_slot_outbox")
        .where("place_id", "in", (eb) =>
          eb
            .selectFrom("cost_place")
            .select("id")
            .where("task_id", "in", taskIds)
            .where("org_id", "in", orgIds)
            .where("org_id", "!=", to.orgId),
        )
        .execute();
      for (const table of ["cost_place", "cost_gap"] as const) {
        await trx
          .updateTable(table)
          .set({ org_id: to.orgId, member_id: to.memberId })
          .where("task_id", "in", taskIds)
          .where("org_id", "in", orgIds)
          .where("received", "=", false)
          .execute();
      }
      const reached: SlotsWhere = (eb) =>
        eb("cost_place.task_id", "in", taskIds);
      await trx
        .updateTable("cost_slot")
        .$call(countedInQueue(reached))
        .execute();
      await trx
        .insertInto("cost_slot_outbox")
        .$call(slotsQueued(reached))
        .execute();
      if (left !== undefined) {
        await trx
          .insertInto("cost_space")
          .values({ org_id: to.orgId, counted_since: left.counted_since })
          .onConflict((conflict) => conflict.column("org_id").doNothing())
          .execute();
      }
    });
  }
}
