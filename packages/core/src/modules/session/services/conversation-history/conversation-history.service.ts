import { Injectable } from "@nestjs/common";
import type {
  ChangedConversation,
  ConversationHold,
  ConversationPlacesAsk,
  HeardConversation,
  SessionConversationPlace,
} from "@repo/core/modules/session/domain/session/session.types";
import { ConversationHoldService } from "@repo/core/modules/session/services/conversation-hold/conversation-hold.service";
import { EarlierConversationService } from "@repo/core/modules/session/services/earlier-conversation/earlier-conversation.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";

export interface ConversationHistory {
  placesOf(ask: ConversationPlacesAsk): Promise<SessionConversationPlace[]>;
  changedSince(since: Date): Promise<ChangedConversation[]>;
  leftSince(since: Date): Promise<ChangedConversation[]>;
  holdsOf(
    places: readonly SessionConversationPlace[],
  ): Promise<ConversationHold[]>;
  lastRepliesOf(
    places: readonly SessionConversationPlace[],
  ): Promise<HeardConversation[]>;
}

@Injectable()
export class ConversationHistoryService implements ConversationHistory {
  public constructor(
    private readonly conversations: SessionConversationService,
    private readonly earlier: EarlierConversationService,
    private readonly holds: ConversationHoldService,
    private readonly log: SessionEventLogService,
  ) {}

  public placesOf(
    ask: ConversationPlacesAsk,
  ): Promise<SessionConversationPlace[]> {
    return this.conversations.placesOf(ask);
  }

  public changedSince(since: Date): Promise<ChangedConversation[]> {
    return this.conversations.changedSince(since);
  }

  public leftSince(since: Date): Promise<ChangedConversation[]> {
    return this.earlier.repliedSince(since);
  }

  public holdsOf(
    places: readonly SessionConversationPlace[],
  ): Promise<ConversationHold[]> {
    return this.holds.holdsOf(places);
  }

  public lastRepliesOf(
    places: readonly SessionConversationPlace[],
  ): Promise<HeardConversation[]> {
    return this.log.lastRepliesOf(places);
  }
}
