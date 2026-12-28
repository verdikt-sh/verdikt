import { Inject, Injectable } from "@nestjs/common";
import type { ConversationMessage } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  CONVERSATION_STORE_PORT,
  type ConversationPlace,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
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
    private readonly agents: AgentProviderService,
  ) {}

  public async ofTask(taskId: string): Promise<SessionRecordView[]> {
    return this.recordsOf(await this.sessions.findEveryByTasks([taskId]));
  }

  public async archivedOrOf(
    taskIds: readonly string[],
  ): Promise<SessionRecordView[]> {
    const [archived, ofTasks] = await Promise.all([
      this.sessions.findArchived(),
      this.sessions.findEveryByTasks(taskIds),
    ]);
    return this.recordsOf([
      ...new Map(
        [...archived, ...ofTasks].map((session) => [session.id, session]),
      ).values(),
    ]);
  }

  public async conversationOf(
    sessionId: string,
  ): Promise<SessionConversationView | null> {
    const session = await this.sessions.getById(sessionId);
    const place = session === null ? null : placeOf(session);
    return session === null || place === null
      ? null
      : this.said(session, place);
  }

  public async conversationIn(
    sessionId: string,
    file: string,
  ): Promise<SessionConversationView | null> {
    const session = await this.sessions.getById(sessionId);
    return session === null
      ? null
      : this.said(session, { conversationId: session.conversationId, file });
  }

  private async recordsOf(
    sessions: readonly SessionAggregate[],
  ): Promise<SessionRecordView[]> {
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

  private async said(
    { id: sessionId, agent }: SessionAggregate,
    place: ConversationPlace,
  ): Promise<SessionConversationView | null> {
    const conversation =
      this.agents.find(agent)?.sessions?.conversation ?? null;
    if (conversation === null) {
      return null;
    }
    const read = await this.store.lastLines(sessionId, {
      place,
      maxBytes: CONVERSATION_READ_BYTES,
    });
    return read === null
      ? null
      : {
          messages: read.lines.flatMap(
            (line) => conversation.saidIn(line) ?? [],
          ),
          whole: read.whole,
        };
  }
}
