import { Inject, Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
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
  agent: string;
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
    private readonly agents: AgentProviderService,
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
    const views = (await this.forTasks([taskId])).get(taskId) ?? [];
    return views.find((view) => this.mayBeBusy(view)) ?? null;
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
        .filter((view) => this.mayBeBusy(view))
        .map(({ id }) => id),
    );
  }

  public async titlesOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, string>> {
    const sessions = await this.sessions.findByIds(sessionIds);
    return new Map(sessions.map(({ id, title }) => [id, title]));
  }

  public async callersOf(
    sessionIds: readonly string[],
  ): Promise<Map<string, SessionCaller>> {
    const sessions = await this.sessions.findByIds(sessionIds);
    return new Map(
      sessions.map((session) => [
        session.id,
        {
          taskId: session.taskId,
          laneId: session.laneId,
          agent:
            this.agents.find(session.agent)?.description.shortLabel ??
            session.agent,
        },
      ]),
    );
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
      agent: session.agent,
    };
  }

  private mayBeBusy({ id, state, status }: SessionView): boolean {
    return isBusy(status) || (state === "on" && this.status.isSilent(id));
  }
}
