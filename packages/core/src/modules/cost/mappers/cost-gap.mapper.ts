import {
  COST_GAP_REASONS,
  type CostGap,
  type CostGapReason,
  type LeftConversation,
} from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type { CostGapTable } from "@repo/db/sqlite/tables/cost-gap.table";
import type { CostLeftConversationTable } from "@repo/db/sqlite/tables/cost-left-conversation.table";
import type { Insertable } from "kysely";

export function gapIdOf({
  sessionId,
  conversationId,
}: Pick<CostGap, "conversationId" | "sessionId">): string {
  return `${sessionId}:${conversationId}`;
}

export function gapReasonOf(stored: string): CostGapReason {
  return COST_GAP_REASONS.find((reason) => reason === stored) ?? "read-failed";
}

export function gapRowOf(gap: CostGap): Insertable<CostGapTable> {
  return {
    id: gapIdOf(gap),
    org_id: gap.owner.orgId,
    member_id: gap.owner.memberId,
    task_id: gap.taskId,
    session_id: gap.sessionId,
    conversation_id: gap.conversationId,
    conversation_file: gap.conversationFile,
    agent: gap.agent,
    agent_version: gap.agentVersion,
    reason: gap.reason,
    missing: gap.missing,
    from_at: gap.from,
    to_at: gap.to,
  };
}

export function leftRowOf(
  left: LeftConversation,
): Insertable<CostLeftConversationTable> {
  return {
    id: gapIdOf(left),
    task_id: left.taskId,
    session_id: left.sessionId,
    conversation_id: left.conversationId,
    conversation_file: left.conversationFile,
    left_at: left.leftAt,
  };
}
