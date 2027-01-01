import type {
  MissingConversation,
  UnreadReplies,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";
import type { ConversationHold } from "@repo/core/modules/cost/domain/conversation-hold/conversation-hold.types";
import type { CostOwner } from "@repo/core/modules/cost/domain/cost-place/cost-place.types";

export const COST_GAP_REASONS = [
  "agent-reports-nothing",
  "file-gone",
  "format-unknown",
  "history-off",
  "read-failed",
] as const satisfies readonly (
  | MissingConversation
  | "agent-reports-nothing"
  | "format-unknown"
  | "read-failed"
)[];

export type CostGapReason = (typeof COST_GAP_REASONS)[number];

export type ShownGapReason = CostGapReason | "only-on-server";

export type UntoldReason = Exclude<CostGapReason, "format-unknown">;

export interface UncountedTime {
  sessionId: string;
  reason: CostGapReason;
  missing: "all" | "part";
  from: Date;
  to: Date;
  agentVersion: string | null;
}

export type KnownGap = Pick<UncountedTime, "agentVersion" | "from" | "to">;

export interface CostGap extends UncountedTime {
  conversationId: string;
  conversationFile: string | null;
  owner: CostOwner;
  taskId: string;
  agent: string;
}

export interface LeftConversation {
  taskId: string;
  sessionId: string;
  conversationId: string;
  conversationFile: string;
  leftAt: Date;
}

export interface ReadConversation {
  untold: UntoldReason | null;
  unread: UnreadReplies | null;
  readAt: Date | null;
  lastToldAt: Date | null;
  holds: readonly ConversationHold[];
}

export interface HeardSession {
  sessionId: string;
  startedAt: Date;
  lastActiveAt: Date;
  lastReplyAt: Date | "never" | "unknown";
  lastEndAt: Date | null;
  counted: boolean;
  countedSince: Date;
  gap: KnownGap | null;
}
