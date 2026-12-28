import { Inject, Injectable } from "@nestjs/common";
import type {
  CostsAppended,
  CostsForgotten,
  CostsWho,
  PulledCosts,
  SharedCostSession,
  SharedCostSlot,
} from "@repo/server-contract/costs.contract";
import type { Expression, ExpressionBuilder, SqlBool } from "kysely";

import { CostRowMapper } from "~/costs/database/cost-row.mapper";
import {
  COSTS_DB,
  type CostsDb,
  type CostsTables,
  type CostsTransaction,
} from "~/costs/database/costs.tables";
import {
  notifyReached,
  reachedSequence,
  takeSequence,
} from "~/sync/sync.service";

interface MemberCosts {
  organizationId: string;
  memberId: string;
  at: Date;
}

export interface CostsToKeep extends MemberCosts {
  slots: readonly SharedCostSlot[];
  sessions: readonly SharedCostSession[];
}

export interface CostsToForget extends MemberCosts {
  taskIds: readonly string[];
}

export interface CostWindow {
  organizationId: string;
  memberId: string;
  who: CostsWho;
  after: number;
  limit: number;
}

interface BoundedWindow extends CostWindow {
  reached: number;
}

interface NumberedCosts extends CostsToKeep {
  first: number;
}

interface RowsToNumber {
  organizationId: string;
  count: number;
}

const COST_TABLES = [
  "member_cost_slot",
  "member_cost_session",
  "member_cost_forgotten",
] as const;

function lastOfEach<Item>(
  items: readonly Item[],
  idOf: (item: Item) => string,
): Item[] {
  return [...new Map(items.map((item) => [idOf(item), item])).values()];
}

function inWindow(
  eb: ExpressionBuilder<CostsTables, keyof CostsTables>,
  window: BoundedWindow,
): Expression<SqlBool> {
  return eb.and([
    eb("org_id", "=", window.organizationId),
    eb("sync_seq", ">", String(window.after)),
    eb("sync_seq", "<=", String(window.reached)),
    ...(window.who === "me" ? [eb("member_id", "=", window.memberId)] : []),
  ]);
}

@Injectable()
export class CostRepository {
  readonly #rows = new CostRowMapper();

  public constructor(@Inject(COSTS_DB) private readonly db: CostsDb) {}

  public async keep(toKeep: CostsToKeep): Promise<CostsAppended> {
    const slots = lastOfEach(toKeep.slots, ({ id }) => id);
    const sessions = lastOfEach(toKeep.sessions, ({ sessionId }) => sessionId);
    const kept = { slots: slots.length, sessions: sessions.length };
    const count = kept.slots + kept.sessions;
    if (count > 0) {
      const { organizationId } = toKeep;
      await this.numbered({ organizationId, count }, async (trx, first) => {
        const costs = { ...toKeep, slots, sessions };
        await this.replaceSlots(trx, { ...costs, first });
        await this.replaceSessions(trx, {
          ...costs,
          first: first + kept.slots,
        });
      });
    }
    return kept;
  }

  public async forget({
    organizationId,
    memberId,
    at,
    taskIds,
  }: CostsToForget): Promise<CostsForgotten> {
    const tasks = [...new Set(taskIds)];
    const count = tasks.length;
    await this.numbered({ organizationId, count }, async (trx, first) => {
      for (const table of COST_TABLES) {
        await trx
          .deleteFrom(table)
          .where("org_id", "=", organizationId)
          .where("member_id", "=", memberId)
          .where("task_id", "in", tasks)
          .execute();
      }
      await trx
        .insertInto("member_cost_forgotten")
        .values(
          tasks.map((taskId, index) => ({
            org_id: organizationId,
            member_id: memberId,
            task_id: taskId,
            sync_seq: String(first + index),
            forgotten_at: at,
          })),
        )
        .execute();
    });
    return { tasks: count };
  }

  public after(window: CostWindow): Promise<PulledCosts> {
    return this.db
      .transaction()
      .setIsolationLevel("repeatable read")
      .setAccessMode("read only")
      .execute(async (trx) => {
        const reached = await reachedSequence(trx, window.organizationId);
        return this.pageOf(trx, { ...window, reached });
      });
  }

  private async pageOf(
    trx: CostsTransaction,
    window: BoundedWindow,
  ): Promise<PulledCosts> {
    const forgotten = await trx
      .selectFrom("member_cost_forgotten")
      .selectAll()
      .where((eb) => inWindow(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const slots = await trx
      .selectFrom("member_cost_slot")
      .selectAll()
      .where((eb) => inWindow(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const sessions = await trx
      .selectFrom("member_cost_session")
      .selectAll()
      .where((eb) => inWindow(eb, window))
      .orderBy("sync_seq")
      .limit(window.limit)
      .execute();
    const lastOfFullPage = [...forgotten, ...slots, ...sessions]
      .map(({ sync_seq }) => Number(sync_seq))
      .toSorted((a, b) => a - b)
      .at(window.limit - 1);
    const cursor = lastOfFullPage ?? window.reached;
    const isInPage = ({ sync_seq }: { sync_seq: string }): boolean =>
      Number(sync_seq) <= cursor;
    return {
      who: window.who,
      forgotten: forgotten
        .filter(isInPage)
        .map((row) => ({ memberId: row.member_id, taskId: row.task_id })),
      slots: slots.filter(isInPage).map((row) => this.#rows.toRemoteSlot(row)),
      sessions: sessions
        .filter(isInPage)
        .map((row) => this.#rows.toRemoteSession(row)),
      cursor,
      more: lastOfFullPage !== undefined,
    };
  }

  private async numbered(
    { organizationId, count }: RowsToNumber,
    write: (trx: CostsTransaction, first: number) => Promise<void>,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const reached = await takeSequence(trx, { organizationId, count });
      await write(trx, reached - count + 1);
      await notifyReached(trx, { organizationId, seq: reached });
    });
  }

  private async replaceSlots(
    trx: CostsTransaction,
    { slots, first, ...member }: NumberedCosts,
  ): Promise<void> {
    if (slots.length === 0) {
      return;
    }
    await trx
      .deleteFrom("member_cost_slot")
      .where("org_id", "=", member.organizationId)
      .where("member_id", "=", member.memberId)
      .where(
        "id",
        "in",
        slots.map(({ id }) => id),
      )
      .execute();
    await trx
      .insertInto("member_cost_slot")
      .values(
        slots.map((slot, index) =>
          this.#rows.toSlotRow(slot, { ...member, seq: first + index }),
        ),
      )
      .execute();
  }

  private async replaceSessions(
    trx: CostsTransaction,
    { sessions, first, ...member }: NumberedCosts,
  ): Promise<void> {
    if (sessions.length === 0) {
      return;
    }
    await trx
      .deleteFrom("member_cost_session")
      .where("org_id", "=", member.organizationId)
      .where("member_id", "=", member.memberId)
      .where(
        "session_id",
        "in",
        sessions.map(({ sessionId }) => sessionId),
      )
      .execute();
    await trx
      .insertInto("member_cost_session")
      .values(
        sessions.map((session, index) =>
          this.#rows.toSessionRow(session, { ...member, seq: first + index }),
        ),
      )
      .execute();
  }
}
