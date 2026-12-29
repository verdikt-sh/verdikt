import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import type {
  ReceivedSession,
  ReceivedSlot,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import type { CostExchangeTable } from "@repo/db/sqlite/tables/cost-exchange.table";
import type { CostGapTable } from "@repo/db/sqlite/tables/cost-gap.table";
import type { CostPlaceTable } from "@repo/db/sqlite/tables/cost-place.table";
import type { CostSlotTable } from "@repo/db/sqlite/tables/cost-slot.table";
import type { Insertable, Selectable } from "kysely";

export function receivedPlaceRow(
  orgId: string,
  slot: ReceivedSlot,
): Insertable<CostPlaceTable> {
  return {
    key: ["received", orgId, slot.memberId, slot.key].join(":"),
    org_id: orgId,
    member_id: slot.memberId,
    task_id: slot.taskId,
    session_id: slot.sessionId,
    run_id: slot.runId,
    step_seq: slot.stepSeq,
    attempt: slot.attempt,
    flow: slot.flow,
    flow_personal: slot.flowPersonal,
    step: slot.step,
    skill: slot.skill,
    skill_personal: slot.skillPersonal,
    agent: slot.agent,
    model: slot.model,
    received: true,
  };
}

export function receivedSlotRow(
  placeId: number,
  slot: ReceivedSlot,
): Insertable<CostSlotTable> {
  return {
    place_id: placeId,
    slot_at: slot.slotAt,
    input_tokens: slot.inputTokens,
    cache_read_tokens: slot.cacheReadTokens,
    cache_write_short_tokens: slot.cacheWriteShortTokens,
    cache_write_long_tokens: slot.cacheWriteLongTokens,
    output_tokens: slot.outputTokens,
    web_searches: slot.webSearches,
    replies: slot.replies,
    usd_nanos: slot.usdNanos,
    unpriced_replies: slot.unpricedReplies,
  };
}

export function receivedGapRows(
  orgId: string,
  { sessionId, memberId, taskId, agent, gaps }: ReceivedSession,
): Insertable<CostGapTable>[] {
  return gaps.map((gap, index) => ({
    id: ["received", orgId, memberId, sessionId, index].join(":"),
    org_id: orgId,
    member_id: memberId,
    task_id: taskId,
    session_id: sessionId,
    conversation_id: "",
    conversation_file: null,
    agent,
    agent_version: null,
    reason: gap.reason,
    missing: gap.missing,
    from_at: gap.from,
    to_at: gap.to,
    received: true,
  }));
}

export class CostExchangeMapper implements PersistenceMapper<
  CostExchangeAggregate,
  CostExchangeTable
> {
  public toDomain(row: Selectable<CostExchangeTable>): CostExchangeAggregate {
    return new CostExchangeAggregate({
      id: row.org_id,
      props: {
        memberId: row.member_id,
        who: row.who === "everyone" ? "everyone" : "me",
        cursor: row.cursor,
        receivedSince: row.received_since,
        resentAt: row.resent_at,
        pulledAt: row.pulled_at,
      },
      createdAt: row.opened_at,
      updatedAt: row.pulled_at ?? row.opened_at,
    });
  }

  public toPersistence(
    exchange: CostExchangeAggregate,
  ): Insertable<CostExchangeTable> {
    return {
      org_id: exchange.orgId,
      member_id: exchange.memberId,
      who: exchange.who,
      cursor: exchange.cursor,
      received_since: exchange.receivedSince,
      opened_at: exchange.createdAt,
      resent_at: exchange.resentAt,
      pulled_at: exchange.pulledAt,
    };
  }
}
