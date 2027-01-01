import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
  type KeptRead,
  type KeptWhole,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { ConversationKeptEvent } from "@repo/core/modules/session/domain/session/conversation-kept.event";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import {
  type ConversationBroughtBack,
  type ConversationsElsewhere,
  type MovedConversations,
  SessionConversationBringBackService,
} from "@repo/core/modules/session/services/session-conversation-bring-back/session-conversation-bring-back.service";
import { SessionLeavingService } from "@repo/core/modules/session/services/session-leaving/session-leaving.service";

@Injectable()
export class SessionCopyService {
  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly homes: ConversationHomeService,
    private readonly broughtBack: SessionConversationBringBackService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    public readonly leaving: SessionLeavingService,
  ) {}

  public bringBackFrom(elsewhere: ConversationsElsewhere): void {
    this.broughtBack.bringBackFrom(elsewhere);
  }

  public bringMovedBackWith(moved: MovedConversations): void {
    this.broughtBack.bringMovedBackWith(moved);
  }

  public movedAmong(
    conversationIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    return this.broughtBack.movedAmong(conversationIds);
  }

  public bringBack(sessionId: string): Promise<void> {
    return this.broughtBack.bringBack(sessionId);
  }

  public bringBackWhole(
    sessionId: string,
    asked: { evenIfHere: boolean },
  ): Promise<ConversationBroughtBack | "here"> {
    return this.broughtBack.bringBackWhole(sessionId, asked);
  }

  public async whoseIs(
    sessionId: string,
  ): Promise<{ taskId: string; conversationId: string } | null> {
    const session = await this.sessions.getById(sessionId);
    return session === null
      ? null
      : { taskId: session.taskId, conversationId: session.conversationId };
  }

  public async refreshed(
    {
      sessionId,
      conversationId,
    }: {
      sessionId: string;
      conversationId: string;
    },
    { onlyAdds }: { onlyAdds: boolean } = { onlyAdds: false },
  ): Promise<KeptWhole | "absent" | "too-large" | "replaced"> {
    const session = await this.sessions.getById(sessionId);
    const place = session === null ? null : this.homes.placeOf(session);
    if (place?.conversationId !== conversationId) {
      return "absent";
    }
    const kept = await this.store.keep(sessionId, {
      place,
      at: this.clock.now(),
      onlyAdds,
    });
    if (kept === "kept" && session !== null) {
      this.events.publish(
        new ConversationKeptEvent(
          session.taskId,
          sessionId,
          conversationId,
          place.file,
        ),
      );
    }
    return kept === "too-large" || kept === "replaced"
      ? kept
      : ((await this.store.keptWhole(sessionId, conversationId)) ?? "absent");
  }

  public whole({
    sessionId,
    conversationId,
  }: {
    sessionId: string;
    conversationId: string;
  }): Promise<KeptWhole | null> {
    return this.store.keptWhole(sessionId, conversationId);
  }

  public hold<Result>(
    sessionId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.store.hold(sessionId, work);
  }

  public read(sessionId: string, read: KeptRead): AsyncIterable<Uint8Array> {
    return this.store.readKept(sessionId, read);
  }

  public valuesOf(
    sessionId: string,
    read: KeptRead,
  ): AsyncIterable<Uint8Array | null> {
    return this.store.valuesOf(sessionId, read);
  }
}
