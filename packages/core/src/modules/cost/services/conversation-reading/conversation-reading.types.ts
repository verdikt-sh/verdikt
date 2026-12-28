import type {
  TokenReading,
  UnreadReplies,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { ConversationHold } from "@repo/core/modules/cost/domain/conversation-hold/conversation-hold.types";
import type { UntoldReason } from "@repo/core/modules/cost/domain/cost-gap/cost-gap.types";
import type { SessionConversationPlace } from "@repo/core/modules/session/session.service";

export interface LeftConversation {
  conversationId: string;
  conversationFile: string | null;
}

export interface AskedConversation {
  sessionId: string;
  left: LeftConversation | null;
}

export interface CostConversation {
  conversationId: string;
  conversationFile: string | null;
  agent: SessionConversationPlace["agent"];
  sessions: readonly SessionConversationPlace[];
  holders: readonly SessionConversationPlace[];
  holds: readonly ConversationHold[];
}

export interface ConversationReading {
  conversation: CostConversation;
  reading: TokenReading;
}

export interface EndedReading {
  conversation: CostConversation;
  untold: UntoldReason | null;
  unread: UnreadReplies | null;
  readAt: Date | null;
  lastToldAt: Date | null;
}
