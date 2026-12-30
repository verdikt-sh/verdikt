import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  type AccountOfStart,
  AgentAccountService,
  type StartingSession,
} from "@repo/core/modules/agent-account/agent-account.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  type FolderOfSession,
  type LockedFolders,
  NO_LOCKED_FOLDER,
  NO_SESSION_FOLDER,
  type SessionStart,
  type SessionStartInput,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import { SessionProgramEndedEvent } from "@repo/core/modules/session/domain/session/session-program-ended.event";
import { SessionProgramFailedEvent } from "@repo/core/modules/session/domain/session/session-program-failed.event";
import { SessionStepStartedEvent } from "@repo/core/modules/session/domain/session/session-step-started.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionConversationNotFoundException,
  SessionOffException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  isBusy,
  type SessionExit,
  type TurnedSession,
} from "@repo/core/modules/session/domain/session/session.types";
import { ConversationQueueService } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.service";
import { SessionAgentService } from "@repo/core/modules/session/services/session-agent/session-agent.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionLastReplyService } from "@repo/core/modules/session/services/session-last-reply/session-last-reply.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

interface PreparedStartInput {
  folders: LockedFolders;
  folderOf: FolderOfSession;
  account: AccountOfStart | null;
  queued?: QueuedSession | null;
}

const QUIT_COPY_TIMEOUT_MS = 400;

@Injectable()
export class SessionProgramService {
  private readonly logger: LoggerPort;
  private readonly endedByTurn = new Set<string>();
  private quits = false;

  public constructor(
    private readonly processes: ProcessService,
    private readonly accounts: AgentAccountService,
    private readonly sessionStart: SessionStartDomainService,
    private readonly clock: ClockService,
    private readonly writer: SessionWriteService,
    private readonly status: SessionStatusService,
    private readonly hooks: SessionHooksService,
    private readonly log: SessionEventLogService,
    private readonly conversations: SessionConversationService,
    private readonly queue: ConversationQueueService,
    private readonly reports: SessionStatusReportService,
    private readonly agents: SessionAgentService,
    private readonly environments: SessionEnvironmentService,
    private readonly lastReplies: SessionLastReplyService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public start<T>(
    {
      sessionId,
      folders = NO_LOCKED_FOLDER,
      signal,
      runId = null,
      folderOf = NO_SESSION_FOLDER,
    }: SessionStartInput,
    spawn: (start: SessionStart) => Promise<T>,
  ): Promise<T> {
    const starts = async (
      queued: QueuedSession,
      account: AccountOfStart | null,
    ): Promise<{ started: T } | "account-changed"> => {
      const start = await this.startedOrOff(queued, {
        folders,
        folderOf,
        account,
      });
      const { agent } = await this.writer.found(sessionId);
      if (
        !(await this.settles(
          { sessionId, taskId: start.taskId, agent },
          account,
        ))
      ) {
        return "account-changed";
      }
      const session = await this.writer.found(sessionId);
      const playsStep = session.awaitsFirstStart();
      const started = await spawn(start).catch(async (error: unknown) => {
        this.hooks.close(sessionId);
        this.environments.forget(sessionId);
        await this.agents.unstarted(sessionId);
        throw error;
      });
      this.endedByTurn.delete(sessionId);
      if (playsStep) {
        this.stepStarted(session);
      }
      await this.status.keepStarted(queued, { silent: !start.tellsStatus });
      return { started };
    };
    return this.queue.start(sessionId, {
      signal: signal ?? null,
      runId,
      start: async () => {
        try {
          for (;;) {
            const account = await this.accountOf(sessionId, signal ?? null);
            const run = await this.writer.run(sessionId, (queued) =>
              starts(queued, account),
            );
            if (run !== "account-changed") {
              return run.started;
            }
          }
        } catch (error) {
          if (!this.isLive(sessionId)) {
            this.accounts.ended(sessionId);
          }
          throw error;
        }
      },
    });
  }

  public startOf(
    sessionId: string,
    folders: LockedFolders = NO_LOCKED_FOLDER,
  ): Promise<SessionStart> {
    return this.preparedStart(sessionId, {
      folders,
      folderOf: NO_SESSION_FOLDER,
      account: null,
    });
  }

  public async ended(
    sessionId: string,
    exit: SessionExit | null,
  ): Promise<void> {
    if (!this.quits) {
      this.events.publish(new SessionProgramEndedEvent(sessionId));
    }
    const ending = await this.writer.run(sessionId, async (queued) => {
      if (this.quits) {
        return null;
      }
      if (this.isLive(sessionId)) {
        const live = await this.writer.found(sessionId);
        const at = this.clock.now();
        this.log.recordExit(live, { exit, status: live.status, at });
        return null;
      }
      this.hooks.close(sessionId);
      this.environments.forget(sessionId);
      this.reports.forget(sessionId);
      this.conversations.stopped(sessionId);
      this.accounts.ended(sessionId);
      const turnedOff = this.endedByTurn.delete(sessionId);
      const worked = isBusy(await this.status.current(queued));
      const status = await this.status.exited(queued, {
        exit,
        asked: turnedOff || exit === null,
      });
      const ended = await this.writer.found(sessionId);
      const at = this.clock.now();
      this.log.recordExit(ended, { exit, status, at });
      if (turnedOff) {
        this.logger.info("the program of a session turned off ended", {
          sessionId,
        });
        return { exit: null, crash: null };
      }
      await this.writer.write(queued, (session, now) =>
        session.turn("off", now),
      );
      return {
        exit,
        crash:
          worked && exit !== null && status === "failed"
            ? new SessionProgramFailedEvent({
                taskId: ended.taskId,
                sessionId,
                exit,
                at,
              })
            : null,
      };
    });
    if (ending !== null) {
      await this.agents.ended(await this.writer.found(sessionId), ending.exit);
      if (ending.crash !== null) {
        this.events.publish(ending.crash);
      }
    }
  }

  public async quitting(): Promise<void> {
    this.quits = true;
    this.reports.stop();
    const at = this.clock.now();
    await Promise.all([
      this.conversations.quit(QUIT_COPY_TIMEOUT_MS),
      ...this.hooks.openSessions().map((id) => this.leftByQuit(id, at)),
    ]);
  }

  public isQuitting(): boolean {
    return this.quits;
  }

  public turnOff(id: string): Promise<TurnedSession> {
    return this.left(id, (session, at) => session.turn("off", at));
  }

  public async stop(id: string): Promise<{ stillOn: boolean }> {
    const found = { stillOn: false };
    await this.left(id, (session) => {
      found.stillOn = session.isOn();
      return false;
    });
    return found;
  }

  public async archive(id: string): Promise<void> {
    await this.left(id, (session, at) => {
      const archived = session.archive(at);
      return session.turn("off", at) || archived;
    });
  }

  public isLeaving(sessionId: string): boolean {
    return this.endedByTurn.has(sessionId);
  }

  public isLive(sessionId: string): boolean {
    return this.processes.isOwnerLive({ kind: "session", id: sessionId });
  }

  private stepStarted(session: SessionAggregate): void {
    const { id: sessionId, stepIndex } = session;
    if (stepIndex === null) {
      return;
    }
    this.events.publish(
      new SessionStepStartedEvent({
        taskId: session.taskId,
        sessionId,
        conversationId: session.conversationId,
        stepIndex,
        model: session.model,
        effort: session.effort,
        at: this.clock.now(),
      }),
    );
  }

  private async leftByQuit(id: string, at: Date): Promise<void> {
    try {
      const session = await this.writer.found(id);
      this.log.recordExit(session, { exit: null, status: session.status, at });
    } catch (error) {
      this.logger.warn("the end of a program the app quits was not kept", {
        sessionId: id,
        err: error,
      });
    }
  }

  private async left(
    id: string,
    leave: (session: SessionAggregate, at: Date) => boolean,
  ): Promise<TurnedSession> {
    if (this.isLive(id)) {
      await this.lastReplies.written(id);
    }
    const before = { awaited: false };
    const session = await this.writer.change(id, (found, at) => {
      this.endedByTurn.add(id);
      before.awaited =
        found.isOn() && found.awaitsFirstStart() && !this.isLive(id);
      return leave(found, at);
    });
    this.queue.look();
    this.accounts.giveUp(id);
    if (before.awaited && !this.quits) {
      await this.agents.ended(session, null);
    }
    const reaped = await this.processes.reapOwner({ kind: "session", id });
    return { taskId: session.taskId, gone: !reaped.includes("unconfirmed") };
  }

  private async preparedStart(
    sessionId: string,
    { folders, folderOf, account, queued = null }: PreparedStartInput,
  ): Promise<SessionStart> {
    const session = await this.writer.found(sessionId);
    const lock = await folders.lockOf(session.taskId);
    this.sessionStart.refuseIfRefused(session.taskId, lock);
    if (!session.isOn()) {
      throw new SessionOffException("the session is off", {
        metadata: { sessionId },
      });
    }
    await this.conversations.requireStartable(session);
    if (
      queued !== null &&
      account === null &&
      this.agents.hasAccounts(session)
    ) {
      throw new SessionOffException(
        "the session was turned on again after its account was asked",
        { metadata: { sessionId } },
      );
    }
    if (account !== null && queued !== null) {
      await this.conversations.followAccount(queued, account.conversations);
    }
    const accountEnv = account?.env ?? {};
    return {
      taskId: session.taskId,
      laneId: session.laneId,
      noticeIn: (folder) =>
        this.agents.noticeIn(session, { folder, accountEnv }),
      requireIn: (folder) =>
        this.agents.requireIn(session, { folder, accountEnv }),
      ...(await this.agents.startOf(session, {
        lock,
        accountEnv,
        folderOf,
      })),
    };
  }

  private async accountOf(
    sessionId: string,
    signal: AbortSignal | null,
  ): Promise<AccountOfStart | null> {
    const session = await this.writer.found(sessionId);
    if (
      !this.agents.hasAccounts(session) ||
      !session.isOn() ||
      this.isLive(sessionId)
    ) {
      return null;
    }
    const { taskId, agent } = session;
    const account = await this.accounts.take(
      { sessionId, taskId, agent },
      { signal },
    );
    if (account === null) {
      throw new SessionOffException(
        "the session was turned off while its account was awaited",
        { metadata: { sessionId } },
      );
    }
    return account;
  }

  private async settles(
    session: StartingSession,
    account: AccountOfStart | null,
  ): Promise<boolean> {
    if (
      account === null ||
      (await this.accounts.settles(session, account.accountId))
    ) {
      return true;
    }
    this.hooks.close(session.sessionId);
    this.environments.forget(session.sessionId);
    return false;
  }

  private async startedOrOff(
    queued: QueuedSession,
    input: Pick<PreparedStartInput, "account" | "folders" | "folderOf">,
  ): Promise<SessionStart> {
    try {
      return await this.preparedStart(queued.sessionId, { ...input, queued });
    } catch (error) {
      if (error instanceof SessionConversationNotFoundException) {
        await this.writer.write(queued, (found, at) => found.turn("off", at));
      }
      throw error;
    }
  }
}
