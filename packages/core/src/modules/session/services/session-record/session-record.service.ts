import { Inject, Injectable } from "@nestjs/common";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { messageSaidIn } from "@repo/core/modules/session/adapters/transcript/transcript-message.mapper";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { ConversationMessage } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";

const CONVERSATION_READ_BYTES = 8 * 1024 * 1024;

export interface SessionRecordView {
  id: string;
  title: string;
  agent: AgentName;
  lastActiveAt: Date;
  hasConversation: boolean;
}

export interface SessionConversationView {
  messages: ConversationMessage[];
  whole: boolean;
}

function placeOf({
  conversationId,
  conversationFile,
}: SessionAggregate): ConversationPlace | null {
  return conversationFile === null
    ? null
    : { conversationId, file: conversationFile };
}

@Injectable()
export class SessionRecordService {
  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    @Inject(CONVERSATION_STORE_PORT)
    private readonly store: ConversationStorePort,
  ) {}

  public async ofTask(taskId: string): Promise<SessionRecordView[]> {
    const sessions = await this.sessions.findEveryByTasks([taskId]);
    const held = await this.store.held(
      new Map(
        sessions.flatMap((session) => {
          const place = placeOf(session);
          return place === null ? [] : [[session.id, place] as const];
        }),
      ),
    );
    return sessions.map((session) => ({
      id: session.id,
      title: session.title,
      agent: session.agent,
      lastActiveAt: session.lastActiveAt,
      hasConversation: held.has(session.id),
    }));
  }

  public async conversationOf(
    sessionId: string,
  ): Promise<SessionConversationView | null> {
    const session = await this.sessions.getById(sessionId);
    const place = session === null ? null : placeOf(session);
    const read =
      place === null
        ? null
        : await this.store.lastLines(sessionId, {
            place,
            maxBytes: CONVERSATION_READ_BYTES,
          });
    return read === null
      ? null
      : {
          messages: read.lines.flatMap((line) => messageSaidIn(line) ?? []),
          whole: read.whole,
        };
  }
}
