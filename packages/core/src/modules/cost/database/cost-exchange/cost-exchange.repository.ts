import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { CostExchangeRepositoryPort } from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository.port";
import {
  countedInQueue,
  slotsQueued,
  type SlotsWhere,
} from "@repo/core/modules/cost/database/cost-slot.tables";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import type {
  ForgottenTasks,
  ReceivedCosts,
  SentCosts,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import {
  CostExchangeMapper,
  receivedGapRows,
  receivedPlaceRow,
  receivedSlotRow,
} from "@repo/core/modules/cost/mappers/cost-exchange.mapper";

const ROWS_AT_ONCE = 200;

function inBatches<Item>(rows: readonly Item[]): Item[][] {
  return Array.from(
    { length: Math.ceil(rows.length / ROWS_AT_ONCE) },
    (_, at) => rows.slice(at * ROWS_AT_ONCE, (at + 1) * ROWS_AT_ONCE),
  );
}

@Injectable()
export class CostExchangeRepository implements CostExchangeRepositoryPort {
  readonly #mapper = new CostExchangeMapper();

  public constructor(@Inject(COST_DB) private readonly db: CostDb) {}

  public async findAll(): Promise<CostExchangeAggregate[]> {
    const rows = await this.db
      .selectFrom("cost_exchange")
      .selectAll()
      .orderBy("org_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    orgId: AggregateID,
  ): Promise<CostExchangeAggregate | null> {
    const row = await this.db
      .selectFrom("cost_exchange")
      .selectAll()
      .where("org_id", "=", orgId)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    exchanges: CostExchangeAggregate | readonly CostExchangeAggregate[],
  ): Promise<void> {
    const rows = [exchanges]
      .flat()
      .map((one) => this.#mapper.toPersistence(one));
    if (rows.length > 0) {
      await this.db.replaceInto("cost_exchange").values(rows).execute();
    }
  }

  public async delete(exchange: CostExchangeAggregate): Promise<boolean> {
    const result = await this.db
      .deleteFrom("cost_exchange")
      .where("org_id", "=", exchange.orgId)
      .executeTakeFirst();
    return result.numDeletedRows > 0n;
  }

  public open(exchange: CostExchangeAggregate): Promise<void> {
    return this.start(exchange, [
      "cost_session",
      "cost_session_sent",
      "cost_forget_outbox",
    ]);
  }

  public openAgain(exchange: CostExchangeAggregate): Promise<void> {
    return this.start(exchange, ["cost_session", "cost_session_sent"]);
  }

  private async start(
    exchange: CostExchangeAggregate,
    emptied: readonly (
      | "cost_forget_outbox"
      | "cost_session"
      | "cost_session_sent"
    )[],
  ): Promise<void> {
    const { orgId } = exchange;
    await this.db.transaction().execute(async (trx) => {
      const received = trx
        .selectFrom("cost_place")
        .select("id")
        .where("org_id", "=", orgId)
        .where("received", "=", true);
      await trx
        .deleteFrom("cost_slot")
        .where("place_id", "in", received)
        .execute();
      for (const table of ["cost_place", "cost_gap"] as const) {
        await trx
          .deleteFrom(table)
          .where("org_id", "=", orgId)
          .where("received", "=", true)
          .execute();
      }
      for (const table of emptied) {
        await trx.deleteFrom(table).where("org_id", "=", orgId).execute();
      }
      await trx
        .replaceInto("cost_exchange")
        .values(this.#mapper.toPersistence(exchange))
        .execute();
      const counted: SlotsWhere = (eb) => eb("cost_place.org_id", "=", orgId);
      await trx
        .updateTable("cost_slot")
        .$call(countedInQueue(counted))
        .execute();
      await trx
        .insertInto("cost_slot_outbox")
        .$call(slotsQueued(counted))
        .execute();
    });
  }

  public async receive(
    exchange: CostExchangeAggregate,
    { forgotten, slots, sessions }: ReceivedCosts,
  ): Promise<void> {
    const { orgId } = exchange;
    const named = [
      ...new Set([...slots, ...sessions].map(({ sessionId }) => sessionId)),
    ];
    await this.db.transaction().execute(async (trx) => {
      for (const { memberId, taskId } of forgotten) {
        await trx
          .deleteFrom("cost_slot")
          .where("place_id", "in", (eb) =>
            eb
              .selectFrom("cost_place")
              .select("id")
              .where("org_id", "=", orgId)
              .where("member_id", "=", memberId)
              .where("task_id", "=", taskId)
              .where("received", "=", true),
          )
          .execute();
        for (const table of ["cost_place", "cost_gap"] as const) {
          await trx
            .deleteFrom(table)
            .where("org_id", "=", orgId)
            .where("member_id", "=", memberId)
            .where("task_id", "=", taskId)
            .where("received", "=", true)
            .execute();
        }
        await trx
          .deleteFrom("cost_session")
          .where("org_id", "=", orgId)
          .where("member_id", "=", memberId)
          .where("task_id", "=", taskId)
          .execute();
      }
      const countedHere = new Set<string>();
      for (const ids of inBatches(named)) {
        for (const table of ["cost_place", "cost_gap"] as const) {
          const own = await trx
            .selectFrom(table)
            .select("session_id")
            .distinct()
            .where("session_id", "in", ids)
            .where("received", "=", false)
            .execute();
          for (const { session_id } of own) {
            countedHere.add(session_id);
          }
        }
      }
      for (const batch of inBatches(
        slots.filter(({ sessionId }) => !countedHere.has(sessionId)),
      )) {
        const rows = new Map(
          batch.map((slot) => {
            const row = receivedPlaceRow(orgId, slot);
            return [row.key, row];
          }),
        );
        const places = await trx
          .insertInto("cost_place")
          .values([...rows.values()])
          .onConflict((conflict) =>
            conflict.column("key").doUpdateSet((update) => ({
              task_id: update.ref("excluded.task_id"),
            })),
          )
          .returning(["id", "key"])
          .execute();
        const idOf = new Map(places.map(({ key, id }) => [key, id]));
        await trx
          .replaceInto("cost_slot")
          .values(
            batch.flatMap((slot) => {
              const id = idOf.get(receivedPlaceRow(orgId, slot).key);
              return id === undefined ? [] : [receivedSlotRow(id, slot)];
            }),
          )
          .execute();
      }
      for (const batch of inBatches(
        sessions.filter(({ sessionId }) => !countedHere.has(sessionId)),
      )) {
        await trx
          .replaceInto("cost_session")
          .values(
            batch.map(({ sessionId, memberId, taskId, title }) => ({
              org_id: orgId,
              session_id: sessionId,
              member_id: memberId,
              task_id: taskId,
              title,
            })),
          )
          .execute();
        await trx
          .deleteFrom("cost_gap")
          .where("org_id", "=", orgId)
          .where("received", "=", true)
          .where(
            "session_id",
            "in",
            batch.map(({ sessionId }) => sessionId),
          )
          .execute();
        for (const gaps of inBatches(
          batch.flatMap((session) => receivedGapRows(orgId, session)),
        )) {
          await trx.insertInto("cost_gap").values(gaps).execute();
        }
      }
      await trx
        .replaceInto("cost_exchange")
        .values(this.#mapper.toPersistence(exchange))
        .execute();
    });
  }

  public async forgetOthers(exchange: CostExchangeAggregate): Promise<void> {
    const { orgId, memberId } = exchange;
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("cost_slot")
        .where("place_id", "in", (eb) =>
          eb
            .selectFrom("cost_place")
            .select("id")
            .where("org_id", "=", orgId)
            .where("member_id", "!=", memberId)
            .where("received", "=", true),
        )
        .execute();
      for (const table of ["cost_place", "cost_gap"] as const) {
        await trx
          .deleteFrom(table)
          .where("org_id", "=", orgId)
          .where("member_id", "!=", memberId)
          .where("received", "=", true)
          .execute();
      }
      await trx
        .deleteFrom("cost_session")
        .where("org_id", "=", orgId)
        .where("member_id", "!=", memberId)
        .execute();
      await trx
        .replaceInto("cost_exchange")
        .values(this.#mapper.toPersistence(exchange))
        .execute();
    });
  }

  public async sent({ orgId, slots, sessions }: SentCosts): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const batch of inBatches(slots)) {
        await trx
          .deleteFrom("cost_slot_outbox")
          .where((eb) =>
            eb.or(
              batch.map(({ placeId, slotAt, revision }) =>
                eb.and([
                  eb("place_id", "=", placeId),
                  eb("slot_at", "=", slotAt),
                  eb("revision", "<=", revision),
                ]),
              ),
            ),
          )
          .execute();
      }
      const waiting = await trx
        .selectFrom("cost_forget_outbox")
        .select("task_id")
        .where("org_id", "=", orgId)
        .execute();
      const toForget = new Set(waiting.map(({ task_id }) => task_id));
      for (const batch of inBatches(
        sessions.filter(({ taskId }) => !toForget.has(taskId)),
      )) {
        await trx
          .replaceInto("cost_session_sent")
          .values(
            batch.map(({ sessionId, taskId, agent, digest }) => ({
              org_id: orgId,
              session_id: sessionId,
              task_id: taskId,
              agent,
              digest,
            })),
          )
          .execute();
      }
    });
  }

  public async forgotten({ orgId, tasks }: ForgottenTasks): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const batch of inBatches(tasks)) {
        await trx
          .deleteFrom("cost_forget_outbox")
          .where("org_id", "=", orgId)
          .where((eb) =>
            eb.or(
              batch.map(({ taskId, revision }) =>
                eb.and([
                  eb("task_id", "=", taskId),
                  eb("revision", "<=", revision),
                ]),
              ),
            ),
          )
          .execute();
      }
    });
  }
}
