import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionStartDomainService } from "@repo/core/modules/session/domain/services/session-start/session-start.domain-service";
import {
  type LockedFolders,
  NO_LOCKED_FOLDER,
  type SessionStartInput,
  type TaskLock,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import {
  PROCESS_EXIT_EVENT,
  PROCESS_EXIT_N,
} from "@repo/core/modules/session/domain/session-event/session-event.types";
import {
  SessionAggregate,
  type SessionChoices,
} from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SessionAlreadyRunningException,
  SessionConversationNotFoundException,
  SessionOffException,
} from "@repo/core/modules/session/domain/session/session.exceptions";
import type {
  SessionEffort,
  SessionExit,
  SessionPermissionMode,
  SessionState,
  SessionStatus,
  StatusReportState,
  StepStart,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { SessionHooksService } from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionPromptService } from "@repo/core/modules/session/services/session-prompt/session-prompt.service";
import { SessionScreenService } from "@repo/core/modules/session/services/session-screen/session-screen.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import {
  type SessionStatusChange,
  type SessionStatusChanges,
  SessionStatusService,
  type WatchStatusesOptions,
} from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type SessionTitleChange,
  SessionTitleService,
  type WatchTitlesOptions,
} from "@repo/core/modules/session/services/session-title/session-title.service";
import {
  type ArchivedSessionView,
  type SessionView,
  SessionViewService,
} from "@repo/core/modules/session/services/session-view/session-view.service";
import {
  type QueuedSession,
  type SessionPlace,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

export type {
  ArchivedSessionView,
  SessionEffort,
  SessionExit,
  SessionPermissionMode,
  SessionState,
  SessionStatus,
  SessionStatusChange,
  SessionStatusChanges,
  SessionTitleChange,
  SessionView,
  StepStart,
  TaskLock,
  WatchStatusesOptions,
  WatchTitlesOptions,
};

export type { SessionPlace };
export type { SkillCaller } from "@repo/core/modules/session/domain/session/session.types";

export { SESSION_EFFORTS } from "@repo/core/modules/session/domain/session/session.types";

export interface SessionStart {
  taskId: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface PreparedStep {
  index: number;
  waitingToStart: boolean;
}

export interface NewSession extends SessionChoices {
  id: string;
  taskId: string;
  prompt: string;
}

const QUIT_COPY_TIMEOUT_MS = 400;

@Injectable()
export class SessionService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;
  private readonly endedByTurn = new Set<string>();
  private isQuitting = false;
  private locks: LockedFolders = NO_LOCKED_FOLDER;

  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly processes: ProcessService,
    private readonly claudeCode: ClaudeCodeService,
    private readonly sessionStart: SessionStartDomainService,
    private readonly clock: ClockService,
    private readonly writer: SessionWriteService,
    private readonly status: SessionStatusService,
    private readonly hooks: SessionHooksService,
    private readonly log: SessionEventLogService,
    private readonly conversations: SessionConversationService,
    private readonly titles: SessionTitleService,
    private readonly prompts: SessionPromptService,
    private readonly reports: SessionStatusReportService,
    private readonly screens: SessionScreenService,
    private readonly views: SessionViewService,
    private readonly plugins: OrganisationPluginService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.sessions.turnEveryOff(this.clock.now());
    } catch (error) {
      this.logger.error("the sessions left on could not be turned off", {
        err: error,
      });
    }
  }

  public lockWith(locks: LockedFolders): void {
    this.locks = locks;
  }

  public async create(
    session: NewSession,
    step: StepStart | null = null,
  ): Promise<SessionView> {
    if ((await this.sessions.getById(session.id)) !== null) {
      throw new ArgumentInvalidException("a session already has this id");
    }
    await this.refuseIfLocked(session.taskId);
    const created = SessionAggregate.create({
      id: session.id,
      taskId: session.taskId,
      conversationId: randomUUID(),
      prompt: session.prompt,
      model: session.model,
      effort: session.effort,
      permissionMode: session.permissionMode,
      fastMode: session.fastMode,
      at: this.clock.now(),
    });
    if (step !== null) {
      created.prepareStep(step, this.clock.now());
    }
    await this.sessions.save(created);
    this.titles.ask(created).catch((error: unknown) => {
      this.logger.warn("the short title of a session could not be written", {
        sessionId: created.id,
        err: error,
      });
    });
    return this.views.viewOf(created, created);
  }

  public forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, SessionView[]>> {
    return this.views.forTasks(taskIds);
  }

  public countsFor(taskIds: readonly string[]): Promise<Map<string, number>> {
    return this.views.countsFor(taskIds);
  }

  public firstPromptOf(taskId: string): Promise<string | null> {
    return this.prompts.firstPromptOf(taskId);
  }

  public async titleOf(sessionId: string): Promise<string | null> {
    return (await this.sessions.getById(sessionId))?.title ?? null;
  }

  public archived(): Promise<ArchivedSessionView[]> {
    return this.views.archived();
  }

  public async turn(sessionId: string, state: SessionState): Promise<string> {
    if (state === "off") {
      return (await this.turnOff(sessionId)).taskId;
    }
    const session = await this.writer.run(sessionId, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(sessionId)).taskId);
      await this.conversationKept(sessionId);
      return this.writer.write(queued, (found, at) => found.turn("on", at));
    });
    return session.taskId;
  }

  public async startStep(sessionId: string, step: StepStart): Promise<string> {
    const outcome = { prepared: false };
    const session = await this.writer.change(sessionId, (found, at) => {
      outcome.prepared = found.prepareStep(step, at);
      return outcome.prepared;
    });
    const owner = { kind: "session", id: sessionId } as const;
    if (outcome.prepared && this.processes.isOwnerLive(owner)) {
      this.endedByTurn.add(sessionId);
      await this.processes.reapOwner(owner);
    }
    return session.taskId;
  }

  public async preparedStep(sessionId: string): Promise<PreparedStep | null> {
    const session = await this.sessions.getById(sessionId);
    const index = session?.stepIndex ?? null;
    if (index === null) {
      return null;
    }
    return {
      index,
      waitingToStart:
        session?.waitsForStepStart() === true &&
        !this.processes.isOwnerLive({ kind: "session", id: sessionId }),
    };
  }

  public async rename(sessionId: string, title: string): Promise<void> {
    await this.writer.change(sessionId, (session, at) =>
      session.rename(title, at),
    );
  }

  public async archive(sessionId: string): Promise<void> {
    await this.writer.change(sessionId, (session, at) => session.archive(at));
    await this.turnOff(sessionId);
    await this.screens.forget(sessionId);
  }

  public keepScreen(sessionId: string, screen: string): Promise<void> {
    return this.screens.kept(sessionId, screen);
  }

  public lastScreen(sessionId: string): Promise<string | null> {
    return this.screens.last(sessionId);
  }

  public forgetScreens(taskId: string): Promise<void> {
    return this.screens.forgetTask(taskId);
  }

  public async restore(place: SessionPlace): Promise<SessionView> {
    const session = await this.writer.restore(place);
    return this.views.viewOf(session);
  }

  public async turnOffAll(taskId: string): Promise<void> {
    const sessions = await this.sessions.findByTasks([taskId]);
    await Promise.all(sessions.map((session) => this.turnOff(session.id)));
  }

  public start<T>(
    { sessionId, folders = NO_LOCKED_FOLDER }: SessionStartInput,
    spawn: (start: SessionStart) => Promise<T>,
  ): Promise<T> {
    return this.writer.run(sessionId, async (queued) => {
      const start = await this.startedOrOff(queued, folders);
      let started: T;
      try {
        started = await spawn(start);
      } catch (error) {
        this.hooks.close(sessionId);
        throw error;
      }
      this.endedByTurn.delete(sessionId);
      await this.keepStarted(queued);
      return started;
    });
  }

  public async startOf(
    sessionId: string,
    folders: LockedFolders = NO_LOCKED_FOLDER,
  ): Promise<SessionStart> {
    const session = await this.writer.found(sessionId);
    const lock = await folders.lockOf(session.taskId);
    this.sessionStart.refuseIfRefused(session.taskId, lock);
    if (!session.isOn()) {
      throw new SessionOffException("the session is off", {
        metadata: { sessionId },
      });
    }
    if (this.processes.isOwnerLive({ kind: "session", id: sessionId })) {
      throw new SessionAlreadyRunningException(
        "a claude of this session is still running",
        { metadata: { sessionId } },
      );
    }
    await this.conversationReady(session);
    const accepted = await this.claudeCode.accepted({
      model: session.model,
      effort: session.effort,
      fastMode: session.fastMode,
    });
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    const [hooks, plugin] = await Promise.all([
      this.hooks.open(sessionId, {
        taskId: session.taskId,
        stepIndex: session.stepIndex,
        model: session.model,
        effort: accepted.effort,
      }),
      this.plugins.folder(),
    ]);
    return {
      taskId: session.taskId,
      command: accepted.command,
      args: this.sessionStart.argumentsOf(session, {
        effort: accepted.effort,
        fastMode: accepted.fastMode,
        hooksUrl: hooks?.url ?? null,
        hookEvents: accepted.hookEvents,
        theme: accepted.theme,
        lockedFolder,
        pluginDir: plugin?.path ?? null,
      }),
      env: hooks?.env ?? {},
    };
  }

  public async ended(
    sessionId: string,
    exit: SessionExit | null,
  ): Promise<void> {
    await this.writer.run(sessionId, async (queued) => {
      if (this.isQuitting) {
        return;
      }
      this.hooks.close(sessionId);
      this.reports.forget(sessionId);
      this.conversations.stopped(sessionId);
      const turnedOff = this.endedByTurn.delete(sessionId);
      const status = await this.status.exited(queued, {
        exit,
        asked: turnedOff || exit === null,
      });
      await this.recordExit(queued, { exit, status });
      if (turnedOff) {
        this.logger.info("the claude of a session turned off ended", {
          sessionId,
        });
        return;
      }
      await this.writer.write(queued, (session, at) => session.turn("off", at));
    });
  }

  public async quitting(): Promise<void> {
    this.isQuitting = true;
    this.reports.stop();
    await this.conversations.quit(QUIT_COPY_TIMEOUT_MS);
  }

  public reported(sessionId: string, state: StatusReportState): void {
    this.reports.reported(sessionId, state);
  }

  public view(sessionId: string | null, opened = false): Promise<void> {
    return this.status.view(sessionId, opened);
  }

  public markUnread(sessionId: string): Promise<void> {
    return this.status.markUnread(sessionId);
  }

  public watchStatuses(
    options: WatchStatusesOptions,
  ): AsyncGenerator<SessionStatusChanges> {
    return this.status.watch(options);
  }

  public watchTitles(
    options: WatchTitlesOptions,
  ): AsyncGenerator<SessionTitleChange> {
    return this.titles.watch(options);
  }

  private async startedOrOff(
    queued: QueuedSession,
    folders: LockedFolders,
  ): Promise<SessionStart> {
    try {
      return await this.startOf(queued.sessionId, folders);
    } catch (error) {
      if (error instanceof SessionConversationNotFoundException) {
        await this.writer.write(queued, (session, at) =>
          session.turn("off", at),
        );
      }
      throw error;
    }
  }

  private async refuseIfLocked(taskId: string): Promise<void> {
    this.sessionStart.refuseIfRefused(taskId, await this.locks.lockOf(taskId));
  }

  private async conversationKept(sessionId: string): Promise<void> {
    const session = await this.writer.found(sessionId);
    if (
      session.isOn() ||
      session.isArchived() ||
      this.processes.isOwnerLive({ kind: "session", id: sessionId })
    ) {
      return;
    }
    await this.conversationReady(session);
  }

  private async conversationReady(session: SessionAggregate): Promise<void> {
    if (session.started && !(await this.conversations.ready(session))) {
      throw new SessionConversationNotFoundException(
        "the conversation of this session is gone and no copy of it is kept",
        { metadata: { sessionId: session.id } },
      );
    }
  }

  private async turnOff(sessionId: string): Promise<SessionAggregate> {
    const session = await this.writer.change(sessionId, (found, at) => {
      this.endedByTurn.add(sessionId);
      return found.turn("off", at);
    });
    await this.processes.reapOwner({ kind: "session", id: sessionId });
    return session;
  }

  private async recordExit(
    queued: QueuedSession,
    { exit, status }: { exit: SessionExit | null; status: SessionStatus },
  ): Promise<void> {
    const session = await this.writer.found(queued.sessionId);
    this.log.record({
      sessionId: queued.sessionId,
      conversationId: session.conversationId,
      n: PROCESS_EXIT_N,
      event: PROCESS_EXIT_EVENT,
      status,
      body: exit,
      bytes: null,
      at: this.clock.now(),
    });
  }

  private async keepStarted(queued: QueuedSession): Promise<void> {
    const { sessionId } = queued;
    try {
      await this.status.started(queued);
      await this.writer.write(queued, (session, at) => {
        session.start(at);
        session.consumePrompt(at);
        return true;
      });
    } catch (error) {
      this.logger.error("the start of a session could not be kept", {
        sessionId,
        err: error,
      });
    }
  }
}
