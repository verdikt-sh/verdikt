import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { ResolvedAccount } from "@repo/core/modules/claude-account/claude-account.service";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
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
import type { SessionEventMoment } from "@repo/core/modules/session/domain/session-event/session-event.types";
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
  SessionConversation,
  SessionExit,
  SessionState,
  SessionStatus,
  SessionWording,
  StatusReportState,
  StepStart,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionAccountService } from "@repo/core/modules/session/services/session-account/session-account.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  type AnswerDiagnostics,
  SessionHooksService,
} from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionPluginsService } from "@repo/core/modules/session/services/session-plugins/session-plugins.service";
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
  SessionExit,
  SessionPlace,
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

export {
  SESSION_EFFORTS,
  type SessionEffort,
  type SessionPermissionMode,
  SKILL_CALLERS,
  type SkillCaller,
} from "@repo/core/modules/session/domain/session/session.types";

export { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

export interface SessionStart {
  taskId: string;
  command: string;
  args: string[];
  env: Record<string, string>;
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
    private readonly plugins: SessionPluginsService,
    private readonly environments: SessionEnvironmentService,
    private readonly accounts: SessionAccountService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    this.accounts.turnOffWith((sessionId) => this.turnOff(sessionId));
    try {
      await this.sessions.turnEveryOff(this.clock.now());
    } catch (error) {
      this.logger.error("the sessions left on could not be turned off", {
        err: error,
      });
    }
  }

  public answerDiagnosticsWith(answer: AnswerDiagnostics): void {
    this.hooks.answerDiagnosticsWith(answer);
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

  public conversationsOf(taskId: string): Promise<SessionConversation[]> {
    return this.conversations.conversationsOf(taskId);
  }

  public firstPromptOf(taskId: string): Promise<string | null> {
    return this.prompts.firstPromptOf(taskId);
  }

  public async titleOf(sessionId: string): Promise<string | null> {
    return (await this.sessions.getById(sessionId))?.title ?? null;
  }

  public async wordings(): Promise<SessionWording[]> {
    return (await this.sessions.findAll()).map((session) => session.wording);
  }

  public eventsOf(sessionId: string): Promise<SessionEventMoment[]> {
    return this.log.momentsOf(sessionId);
  }

  public environmentNamesOf(sessionId: string): string[] {
    return this.environments.namesOf(sessionId);
  }

  public accountOf(sessionId: string): ResolvedAccount | null {
    return this.accounts.accountOf(sessionId);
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
      await this.conversations.requireKept(sessionId);
      return this.writer.write(queued, (found, at) => found.turn("on", at));
    });
    return session.taskId;
  }

  public async startStep(
    fromSessionId: string,
    { sessionId, step }: { sessionId: string; step: StepStart },
  ): Promise<SessionView> {
    const from = await this.writer.found(fromSessionId);
    const created = await this.create(
      {
        id: sessionId,
        taskId: from.taskId,
        prompt: step.prompt,
        model: step.model,
        effort: step.effort,
        permissionMode: from.permissionMode,
        fastMode: from.fastMode,
      },
      step,
    );
    await this.turnOff(fromSessionId).catch((error: unknown) => {
      this.logger.warn("the session of the previous step stays on", {
        sessionId: fromSessionId,
        err: error,
      });
    });
    return created;
  }

  public async waitsForStepStart(sessionId: string): Promise<boolean> {
    const session = await this.sessions.getById(sessionId);
    return (
      session?.waitsForStepStart() === true &&
      !this.processes.isOwnerLive({ kind: "session", id: sessionId })
    );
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
    return this.views.viewOf(await this.writer.restore(place));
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
      const started = await spawn(start).catch((error: unknown) => {
        this.hooks.close(sessionId);
        this.environments.forget(sessionId);
        this.accounts.forgotten(sessionId);
        throw error;
      });
      this.accounts.kept(sessionId);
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
    await this.conversations.requireReady(session);
    const accepted = await this.claudeCode.accepted({
      model: session.model,
      effort: session.effort,
      fastMode: session.fastMode,
    });
    const account = await this.accounts.starting(session);
    const lockedFolder = this.sessionStart.lockedFolderOf(session.taskId, lock);
    const [hooks, plugins] = await Promise.all([
      this.hooks.open(sessionId, {
        taskId: session.taskId,
        stepIndex: session.stepIndex,
        model: session.model,
        effort: accepted.effort,
        claudeCodeVersion: accepted.version,
      }),
      this.plugins.plugins(),
    ]);
    const env = { ...plugins.env, ...hooks?.env };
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
        pluginDirs: plugins.folders,
      }),
      env: this.environments.give(sessionId, { ...env, ...account }),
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
      this.environments.forget(sessionId);
      this.accounts.forgotten(sessionId);
      this.reports.forget(sessionId);
      this.conversations.stopped(sessionId);
      const turnedOff = this.endedByTurn.delete(sessionId);
      await this.status.exited(queued, {
        exit,
        asked: turnedOff || exit === null,
      });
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

  private async turnOff(sessionId: string): Promise<SessionAggregate> {
    const session = await this.writer.change(sessionId, (found, at) => {
      this.endedByTurn.add(sessionId);
      return found.turn("off", at);
    });
    await this.processes.reapOwner({ kind: "session", id: sessionId });
    return session;
  }

  private async keepStarted(queued: QueuedSession): Promise<void> {
    try {
      await this.status.started(queued);
      await this.writer.write(queued, (session, at) => {
        session.start(at);
        session.consumePrompt(at);
        return true;
      });
    } catch (error) {
      this.logger.error("the start of a session could not be kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }
}
