import type {
  ReceivedCosts,
  ReceivedSlot,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import { gapReasonOf } from "@repo/core/modules/cost/mappers/cost-gap.mapper";
import type {
  PulledCosts,
  RemoteCostSlot,
  SharedCostSlot,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { CostPlaceTable } from "@repo/db/sqlite/tables/cost-place.table";
import type { CostSlotTable } from "@repo/db/sqlite/tables/cost-slot.table";
import type { Selectable } from "kysely";

const LONGEST_NAME = 256;
const NO_MODEL = "unknown";

type PlacedSlotRow = Selectable<CostPlaceTable> & Selectable<CostSlotTable>;

export function sharedNameOf(name: string | null): string | null {
  return name === null || name === ""
    ? null
    : name.slice(0, LONGEST_NAME).toWellFormed();
}

export function sharedSlotOf(row: PlacedSlotRow): SharedCostSlot {
  const { flow_personal: flowPersonal, skill_personal: skillPersonal } = row;
  return {
    id: `${row.key}:${String(row.slot_at.getTime())}`,
    slotAt: row.slot_at.toISOString(),
    taskId: row.task_id,
    sessionId: row.session_id,
    runId: row.run_id,
    stepSeq: row.step_seq,
    attempt: row.attempt,
    flow: flowPersonal ? null : sharedNameOf(row.flow),
    flowPersonal,
    step: flowPersonal ? null : sharedNameOf(row.step),
    skill: skillPersonal ? null : sharedNameOf(row.skill),
    skillPersonal,
    agent: row.agent,
    model: sharedNameOf(row.model) ?? NO_MODEL,
    inputTokens: row.input_tokens,
    cacheReadTokens: row.cache_read_tokens,
    cacheWriteShortTokens: row.cache_write_short_tokens,
    cacheWriteLongTokens: row.cache_write_long_tokens,
    outputTokens: row.output_tokens,
    webSearches: row.web_searches,
    replies: row.replies,
    usdNanos: row.usd_nanos,
    unpricedReplies: row.unpriced_replies,
  };
}

function receivedSlotOf({ id, slotAt, ...slot }: RemoteCostSlot): ReceivedSlot {
  const [key = id] = id.split(":");
  return { ...slot, key, slotAt: new Date(slotAt) };
}

export function receivedCostsOf(pulled: PulledCosts): ReceivedCosts {
  return {
    who: pulled.who,
    cursor: pulled.cursor,
    forgotten: pulled.forgotten,
    slots: pulled.slots.map(receivedSlotOf),
    sessions: pulled.sessions.map((session) => ({
      ...session,
      gaps: session.gaps.map(({ reason, missing, from, to }) => ({
        reason: gapReasonOf(reason),
        missing,
        from: new Date(from),
        to: new Date(to),
      })),
    })),
  };
}
