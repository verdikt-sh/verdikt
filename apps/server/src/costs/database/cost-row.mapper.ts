import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  costGapSchema,
  type RemoteCostSession,
  type RemoteCostSlot,
  type SharedCostSession,
  type SharedCostSlot,
} from "@repo/server-contract/costs.contract";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

import type { CostsTables } from "~/costs/database/costs.tables";

const GAPS = versionedJson(z.array(costGapSchema));

export interface CostRowStamp {
  organizationId: string;
  memberId: string;
  seq: number;
  at: Date;
}

export class CostRowMapper {
  public toSlotRow(
    slot: SharedCostSlot,
    { organizationId, memberId, seq, at }: CostRowStamp,
  ): Insertable<CostsTables["member_cost_slot"]> {
    return {
      org_id: organizationId,
      member_id: memberId,
      id: slot.id,
      slot_at: new Date(slot.slotAt),
      task_id: slot.taskId,
      session_id: slot.sessionId,
      run_id: slot.runId,
      step_seq: slot.stepSeq,
      attempt: slot.attempt,
      flow: slot.flowPersonal ? null : slot.flow,
      flow_personal: slot.flowPersonal,
      step: slot.flowPersonal ? null : slot.step,
      skill: slot.skillPersonal ? null : slot.skill,
      skill_personal: slot.skillPersonal,
      agent: slot.agent,
      model: slot.model,
      input_tokens: String(slot.inputTokens),
      cache_read_tokens: String(slot.cacheReadTokens),
      cache_write_short_tokens: String(slot.cacheWriteShortTokens),
      cache_write_long_tokens: String(slot.cacheWriteLongTokens),
      output_tokens: String(slot.outputTokens),
      web_searches: slot.webSearches,
      replies: slot.replies,
      usd_nanos: String(slot.usdNanos),
      unpriced_replies: slot.unpricedReplies,
      sync_seq: String(seq),
      received_at: at,
    };
  }

  public toSessionRow(
    session: SharedCostSession,
    { organizationId, memberId, seq, at }: CostRowStamp,
  ): Insertable<CostsTables["member_cost_session"]> {
    return {
      org_id: organizationId,
      member_id: memberId,
      session_id: session.sessionId,
      task_id: session.taskId,
      agent: session.agent,
      title: session.title,
      gaps_json: GAPS.stringify(session.gaps),
      sync_seq: String(seq),
      received_at: at,
    };
  }

  public toRemoteSlot(
    row: Selectable<CostsTables["member_cost_slot"]>,
  ): RemoteCostSlot {
    return {
      id: row.id,
      memberId: row.member_id,
      slotAt: row.slot_at.toISOString(),
      taskId: row.task_id,
      sessionId: row.session_id,
      runId: row.run_id,
      stepSeq: row.step_seq,
      attempt: row.attempt,
      flow: row.flow,
      flowPersonal: row.flow_personal,
      step: row.step,
      skill: row.skill,
      skillPersonal: row.skill_personal,
      agent: row.agent,
      model: row.model,
      inputTokens: Number(row.input_tokens),
      cacheReadTokens: Number(row.cache_read_tokens),
      cacheWriteShortTokens: Number(row.cache_write_short_tokens),
      cacheWriteLongTokens: Number(row.cache_write_long_tokens),
      outputTokens: Number(row.output_tokens),
      webSearches: row.web_searches,
      replies: row.replies,
      usdNanos: Number(row.usd_nanos),
      unpricedReplies: row.unpriced_replies,
    };
  }

  public toRemoteSession(
    row: Selectable<CostsTables["member_cost_session"]>,
  ): RemoteCostSession {
    return {
      sessionId: row.session_id,
      memberId: row.member_id,
      taskId: row.task_id,
      agent: row.agent,
      title: row.title,
      gaps: GAPS.parse(row.gaps_json),
    };
  }
}
