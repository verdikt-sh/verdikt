import { Inject, Injectable } from "@nestjs/common";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { AGENTS } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  isBusy,
  type SessionState,
  type SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import type { SessionPlace } from "@repo/core/modules/session/services/session-write/session-write.service";

export interface ArchivedSessionView {
  id: string;
  title: string;
  taskId: string;
  archivedAt: Date;
}

export interface SessionView {
  id: string;
  title: string;
  status: SessionStatus;
  markedUnread: boolean;
  state: SessionState;
  lastActiveAt: Date;
  conversationMissing: boolean;
}

export interface SessionCaller {
  taskId: string;
  laneId: string | null;
  agent: string;
}

@Injectable()
export class SessionViewService {
  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly status: SessionStatusService,
    private readonly conversations: SessionConversationService,
  ) {}

  public async forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, SessionView[]>> {
    const byTask = new Map<string, SessionView[]>();
    for (const session of await this.sessions.findByTasks(taskIds)) {
      const views = byTask.get(session.taskId) ?? [];
      views.push(this.viewOf(session));
      byTask.set(session.taskId, views);
    }
    return byTask;
  }

  public async busyIn(taskId: string): Promise<SessionView | null> {
    const sessions = (await this.forTasks([taskId])).get(taskId) ?? [];
    return sessions.find(({ status }) => isBusy(status)) ?? null;
  }

  public async busyAmong(
    places: readonly SessionPlace[],
  ): Promise<Set<string>> {
    const held = await this.forTasks([
      ...new Set(places.map(({ taskId }) => taskId)),
    ]);
    return new Set(
      [...held.values()]
        .flat()
        .filter(({ status }) => isBusy(status))
        .map(({ id }) => id),
    );
  }

  public async titlesOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, string>> {
    const sessions = await this.sessions.findByIds(sessionIds);
    return new Map(sessions.map(({ id, title }) => [id, title]));
  }

  public async callerOf(sessionId: string): Promise<SessionCaller | null> {
    const session = await this.sessions.getById(sessionId);
    return session === null
      ? null
      : {
          taskId: session.taskId,
          laneId: session.laneId,
          agent: AGENTS[session.agent].label,
        };
  }

  public async countsFor(
    taskIds: readonly string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const session of await this.sessions.findEveryByTasks(taskIds)) {
      counts.set(session.taskId, (counts.get(session.taskId) ?? 0) + 1);
    }
    return counts;
  }

  public async archived(): Promise<ArchivedSessionView[]> {
    return (await this.sessions.findArchived()).flatMap((session) =>
      session.archivedAt === null
        ? []
        : [
            {
              id: session.id,
              title: session.title,
              taskId: session.taskId,
              archivedAt: session.archivedAt,
            },
          ],
    );
  }

  public viewOf(
    session: SessionAggregate,
    { status, markedUnread } = this.status.markedStatusOf(session.id, session),
  ): SessionView {
    return {
      id: session.id,
      title: session.title,
      status,
      markedUnread,
      state: session.state,
      lastActiveAt: session.lastActiveAt,
      conversationMissing: this.conversations.isMissing(session.id),
    };
  }
}
