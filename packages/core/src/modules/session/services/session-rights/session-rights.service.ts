import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import {
  SessionPermissionDomainService,
  type StartingMode,
  type StartingModeInput,
} from "@repo/core/modules/session/domain/services/session-permission/session-permission.domain-service";
import type { LockedFolders } from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";
import { SessionAgentService } from "@repo/core/modules/session/services/session-agent/session-agent.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import {
  type AwaitedAnswer,
  SessionStatusService,
} from "@repo/core/modules/session/services/session-status/session-status.service";

export interface SessionRights {
  taskId: string;
  agentLabel: string;
  permissionMode: SessionPermissionMode;
  widestMode: SessionPermissionMode;
  sandboxed: boolean;
  awaitsPerson: boolean;
  awaited: AwaitedAnswer[];
  isOn: boolean;
}

export interface PersonAwaited {
  taskId: string;
  sessionId: string;
  questionId: string;
  request: string;
}

export interface SessionModes {
  isWider(mode: SessionPermissionMode, than: SessionPermissionMode): boolean;
  startingMode(input: StartingModeInput): StartingMode;
}

@Injectable()
export class SessionRightsService implements SessionModes {
  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly agents: SessionAgentService,
    private readonly status: SessionStatusService,
    private readonly hooks: SessionHooksService,
    private readonly permissions: SessionPermissionDomainService,
    private readonly events: EventBus,
  ) {}

  public async rightsOf(
    sessionId: string,
    locks: LockedFolders,
  ): Promise<SessionRights | null> {
    const session = await this.sessions.getById(sessionId);
    if (session === null) {
      return null;
    }
    const { id, taskId, agent, permissionMode, status, state, markedUnread } =
      session;
    const lock = await locks.lockOf(taskId);
    const confines = this.agents.confinesOf(session);
    const live = this.hooks.permissionModeOf(id) ?? permissionMode;
    const isRaised = this.isWider(live, permissionMode);
    return {
      taskId,
      agentLabel: this.agents.labelOf(agent),
      permissionMode:
        confines?.permissionMode ?? (isRaised ? permissionMode : live),
      widestMode:
        confines?.permissionMode ?? (isRaised ? live : permissionMode),
      sandboxed: lock.kind !== "none" || confines !== null,
      awaitsPerson:
        this.status.markedStatusOf(id, { status, markedUnread }).status ===
        "needs-input",
      awaited: this.status.awaitedAnswersOf(id),
      isOn: state === "on",
    };
  }

  public isWider(
    mode: SessionPermissionMode,
    than: SessionPermissionMode,
  ): boolean {
    return this.permissions.isWider(mode, than);
  }

  public startingMode(input: StartingModeInput): StartingMode {
    return this.permissions.startingMode(input);
  }

  public async awaitPerson({
    taskId,
    sessionId,
    questionId,
    request,
  }: PersonAwaited): Promise<void> {
    await this.status.awaitPerson(sessionId, true);
    this.events.publish(
      new SessionInputNeededEvent(
        taskId,
        sessionId,
        "permission",
        request,
        null,
        questionId,
      ),
    );
  }

  public personAnswered(sessionId: string): Promise<void> {
    return this.status.awaitPerson(sessionId, false);
  }
}
