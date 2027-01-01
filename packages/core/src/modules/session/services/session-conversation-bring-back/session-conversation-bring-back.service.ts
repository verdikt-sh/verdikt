import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type BroughtConversation,
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionConversationOutdatedException,
  SessionConversationUnreachableException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import { ConversationHomeService } from "@repo/core/modules/session/services/conversation-home/conversation-home.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import type { ReadableDownloads } from "@repo/core/modules/session/services/session-screen/session-screen.service";

export type ConversationBroughtBack =
  | "put-back"
  | "gone"
  | "outdated"
  | "unreachable";

export type MovedConversationBack =
  | "here"
  | "gone"
  | "outdated"
  | "unreachable";

export interface MovedConversations {
  bringBack(sessionId: string): Promise<MovedConversationBack>;
  among(sessionIds: readonly string[]): Promise<ReadonlySet<string>>;
}

export interface ConversationsElsewhere {
  bringBack(
    session: { taskId: string; sessionId: string },
    putBack: (
      brought: BroughtConversation,
    ) => Promise<"put-back" | "incomplete">,
  ): Promise<ConversationBroughtBack>;
}

export interface DownloadedConversations
  extends ReadableDownloads, ConversationsElsewhere {}

@Injectable()
export class SessionConversationBringBackService {
  private readonly logger: LoggerPort;
  private readonly bringing = new Map<string, Promise<void>>();
  private elsewhere: ConversationsElsewhere | null = null;
  private moved: MovedConversations | null = null;

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly conversations: SessionConversationService,
    private readonly homes: ConversationHomeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-conversation-bring-back" });
  }

  public bringBackFrom(elsewhere: ConversationsElsewhere): void {
    this.elsewhere = elsewhere;
  }

  public bringMovedBackWith(moved: MovedConversations): void {
    this.moved = moved;
  }

  public async movedAmong(
    conversationIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    if (this.moved === null || conversationIds.length === 0) {
      return new Set();
    }
    const sessions = await this.sessions.findByConversations(conversationIds);
    const moved = await this.moved.among(sessions.map(({ id }) => id));
    return new Set(
      sessions.flatMap(({ id, conversationId }) =>
        moved.has(id) ? [conversationId] : [],
      ),
    );
  }

  public bringBack(sessionId: string): Promise<void> {
    const running = this.bringing.get(sessionId) ?? null;
    if (running !== null) {
      return running;
    }
    const bringing = this.bringBackNow(sessionId).finally(() => {
      this.bringing.delete(sessionId);
    });
    this.bringing.set(sessionId, bringing);
    return bringing;
  }

  public async bringBackWhole(
    sessionId: string,
    { evenIfHere }: { evenIfHere: boolean },
  ): Promise<ConversationBroughtBack | "here"> {
    await this.bringing.get(sessionId)?.catch(() => null);
    const session = await this.sessions.getById(sessionId);
    if (session === null) {
      return "gone";
    }
    const verdict = evenIfHere
      ? await this.fetched(session)
      : await this.broughtBack(session);
    return verdict === "here" && !(await this.conversations.ready(session))
      ? "gone"
      : verdict;
  }

  private async bringBackNow(sessionId: string): Promise<void> {
    const session = await this.sessions.getById(sessionId);
    if (session === null || !this.conversations.isToResume(session)) {
      return;
    }
    this.assertBack(
      sessionId,
      (await this.moved?.bringBack(sessionId)) ?? "here",
    );
    this.assertBack(sessionId, await this.broughtBack(session));
  }

  private assertBack(
    sessionId: string,
    verdict: ConversationBroughtBack | MovedConversationBack,
  ): void {
    if (verdict === "outdated") {
      this.conversations.forgetMissing(sessionId);
      throw new SessionConversationOutdatedException(
        "the app or the server is too old to bring this conversation back",
        { metadata: { sessionId } },
      );
    }
    if (verdict === "unreachable") {
      this.conversations.forgetMissing(sessionId);
      throw new SessionConversationUnreachableException(
        "the conversation of this session is on a server out of reach",
        { metadata: { sessionId } },
      );
    }
  }

  private async broughtBack(
    session: SessionAggregate,
  ): Promise<ConversationBroughtBack | "here"> {
    const place = this.homes.placeOf(session);
    if (this.elsewhere === null || !session.started || place === null) {
      return "here";
    }
    return (await this.conversations.isHere(session.id, place))
      ? "here"
      : this.fetched(session);
  }

  private async fetched(
    session: SessionAggregate,
  ): Promise<ConversationBroughtBack | "here"> {
    const { id, taskId } = session;
    const place = this.homes.placeOf(session);
    if (this.elsewhere === null || !session.started || place === null) {
      return "here";
    }
    const verdict = await this.elsewhere.bringBack(
      { taskId, sessionId: id },
      (brought) => this.store.putBackFrom(brought, place),
    );
    this.logger.info("a conversation was asked back from the server", {
      sessionId: id,
      verdict,
    });
    return verdict;
  }
}
