import { Injectable } from "@nestjs/common";
import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type {
  ChangedConversation,
  ConversationHold,
  ConversationPlacesAsk,
  HeardConversation,
  SessionConversationPlace,
  TaskConversation,
} from "@repo/core/modules/session/domain/session/session.types";
import { ConversationHoldService } from "@repo/core/modules/session/services/conversation-hold/conversation-hold.service";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import { EarlierConversationService } from "@repo/core/modules/session/services/earlier-conversation/earlier-conversation.service";
import { KeptConversationService } from "@repo/core/modules/session/services/kept-conversation/kept-conversation.service";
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
  foldersOf(agent: string): Promise<string[]>;
  ofTasks(taskIds: readonly string[]): Promise<TaskConversation[]>;
  ofSessions(sessionIds: readonly string[]): Promise<TaskConversation[]>;
  unpackKept(sessionId: string, to: ConversationPlace): Promise<boolean>;
}

@Injectable()
export class ConversationHistoryService implements ConversationHistory {
  public constructor(
    private readonly conversations: SessionConversationService,
    private readonly earlier: EarlierConversationService,
    private readonly holds: ConversationHoldService,
    private readonly log: SessionEventLogService,
    private readonly homes: ConversationHomeService,
    private readonly kept: KeptConversationService,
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

  public foldersOf(agent: string): Promise<string[]> {
    return this.homes.foldersOfAgent(agent);
  }

  public ofTasks(taskIds: readonly string[]): Promise<TaskConversation[]> {
    return this.kept.ofTasks(taskIds);
  }

  public ofSessions(
    sessionIds: readonly string[],
  ): Promise<TaskConversation[]> {
    return this.kept.ofSessions(sessionIds);
  }

  public unpackKept(
    sessionId: string,
    to: ConversationPlace,
  ): Promise<boolean> {
    return this.kept.unpack(sessionId, to);
  }
}
