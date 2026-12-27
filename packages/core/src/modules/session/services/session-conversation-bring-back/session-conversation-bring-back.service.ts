import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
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
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import type { ReadableDownloads } from "@repo/core/modules/session/services/session-screen/session-screen.service";

export type ConversationBroughtBack =
  | "put-back"
  | "gone"
  | "outdated"
  | "unreachable";

export interface ConversationsElsewhere {
  bringBack(
    session: { taskId: string; sessionId: string },
    putBack: (from: string) => Promise<void>,
  ): Promise<ConversationBroughtBack>;
}

export interface DownloadedConversations
  extends ReadableDownloads, ConversationsElsewhere {}

@Injectable()
export class SessionConversationBringBackService {
  private readonly logger: LoggerPort;
  private readonly bringing = new Map<string, Promise<void>>();
  private elsewhere: ConversationsElsewhere | null = null;

  public constructor(
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly conversations: SessionConversationService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-conversation-bring-back" });
  }

  public bringBackFrom(elsewhere: ConversationsElsewhere): void {
    this.elsewhere = elsewhere;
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

  private async bringBackNow(sessionId: string): Promise<void> {
    const session = await this.sessions.getById(sessionId);
    if (session === null || !this.conversations.isToResume(session)) {
      return;
    }
    const verdict = await this.broughtBack(session);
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
    const { id, taskId, conversationId, conversationFile: file } = session;
    if (this.elsewhere === null || !session.started || file === null) {
      return "here";
    }
    const place = { conversationId, file };
    if (await this.conversations.isHere(id, place)) {
      return "here";
    }
    const verdict = await this.elsewhere.bringBack(
      { taskId, sessionId: id },
      (from) => this.store.putBackFrom(from, place),
    );
    this.logger.info("a conversation was asked back from the server", {
      sessionId: id,
      verdict,
    });
    return verdict;
  }
}
