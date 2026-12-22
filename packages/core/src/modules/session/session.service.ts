import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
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
  type NewSessionInput,
  NO_LOCKED_FOLDER,
  type SessionStart,
  type SessionStartInput,
  type TaskLock,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { WorkflowPhase } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";
import type { SessionEventMoment } from "@repo/core/modules/session/domain/session-event/session-event.types";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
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
  StepSessionInput,
  StepStart,
  TurnedSession,
  WorkflowEnd,
  WorkflowEndInput,
  WorkflowPhasesOf,
  WorkflowScriptCopy,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  SessionAgentService,
  type SessionSkillFiles,
} from "@repo/core/modules/session/services/session-agent/session-agent.service";
import {
  type CommandChannel,
  type CommandChannelInput,
  SessionCommandChannelService,
} from "@repo/core/modules/session/services/session-command-channel/session-command-channel.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import {
  SessionEnvironmentService,
  type SessionTools,
} from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  type HookAnswersInput,
  SessionHooksService,
} from "@repo/core/modules/session/services/session-hooks/session-hooks.service";
import { SessionPromptService } from "@repo/core/modules/session/services/session-prompt/session-prompt.service";
import { SessionScreenService } from "@repo/core/modules/session/services/session-screen/session-screen.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import {
  type SessionStatusChanges,
  SessionStatusService,
  type WatchStatusesOptions,
} from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type SessionTitleChange,
  SessionTitleService,
  type WatchTitlesOptions,
} from "@repo/core/modules/session/services/session-title/session-title.service";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import {
  type ArchivedSessionView,
  type SessionView,
  SessionViewService,
} from "@repo/core/modules/session/services/session-view/session-view.service";
import { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import {
  type QueuedSession,
  type SessionPlace,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

export type {
  SessionExit,
  SessionPlace,
  SessionState,
  SessionStatus,
  SessionStatusChanges,
  SessionTools,
  SessionView,
  StepStart,
  TaskLock,
};

export {
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
  type SessionEffort,
  type SessionPermissionMode,
  SKILL_CALLERS,
  type SkillCaller,
} from "@repo/core/modules/session/domain/session/session.types";

export type {
  NewSession,
  NewSessionInput,
  SessionStart,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
export type { SessionToolGrant } from "@repo/core/modules/session/services/session-environment/session-environment.service";
export {
  AGENT_DEFAULT_MODEL,
  AGENT_NAMES,
  type AgentName,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";
export { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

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
    private readonly agents: SessionAgentService,
    private readonly environments: SessionEnvironmentService,
    private readonly channels: SessionCommandChannelService,
    private readonly usage: SessionUsageService,
    private readonly workflowRuns: SessionWorkflowRunService,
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

  public answerHooksWith(answers: HookAnswersInput): void {
    this.hooks.answerHooksWith(answers);
    if (answers.outputs !== undefined) {
      this.agents.outputsWith(answers.outputs);
    }
  }

  public outputRefusal(output: { key: string; value: string }): string | null {
    return this.hooks.stepOutputRefusal(output);
  }

  public commandChannel(input: CommandChannelInput): Promise<CommandChannel> {
    return this.channels.open(input);
  }

  public toolsWith(tools: SessionTools): void {
    this.environments.toolsWith(tools);
  }

  public skillFilesWith(skillFiles: SessionSkillFiles): void {
    this.agents.skillFilesWith(skillFiles);
  }

  public lockWith(locks: LockedFolders): void {
    this.locks = locks;
  }

  public placeWorkflowScript(copy: WorkflowScriptCopy): Promise<string> {
    return this.workflowRuns.placeScript(copy);
  }

  public workflowEndOf(input: WorkflowEndInput): Promise<WorkflowEnd> {
    return this.workflowRuns.endOf(input);
  }

  public workflowPhasesOf(of: WorkflowPhasesOf): Promise<WorkflowPhase[]> {
    return this.workflowRuns.phasesOf(of);
  }

  public async create(
    session: NewSessionInput,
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
      laneId: session.laneId ?? null,
      at: this.clock.now(),
    });
    if (step !== null) {
      await this.conversations.prepareStep(created, step);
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

  public archived(): Promise<ArchivedSessionView[]> {
    return this.views.archived();
  }

  public async turn(id: string, state: SessionState): Promise<TurnedSession> {
    if (state === "off") {
      return this.turnOff(id);
    }
    const session = await this.writer.run(id, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(id)).taskId);
      await this.conversations.requireKept(id);
      return this.writer.write(queued, (found, at) => found.turn("on", at));
    });
    return { taskId: session.taskId, gone: false };
  }

  public async startStep(
    fromSessionId: string,
    { sessionId, step, laneId = null }: StepSessionInput,
  ): Promise<SessionView> {
    const from = await this.writer.found(fromSessionId);
    const created = await this.create(
      {
        id: sessionId,
        taskId: from.taskId,
        laneId,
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

  public limitTokens(sessionId: string, tokens: number): void {
    this.usage.limit(sessionId, tokens);
  }

  public async waitsForStepStart(sessionId: string): Promise<boolean> {
    const session = await this.sessions.getById(sessionId);
    return session?.waitsForStepStart() === true && !this.isLive(sessionId);
  }

  public isLive(sessionId: string): boolean {
    return this.processes.isOwnerLive({ kind: "session", id: sessionId });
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
      const started = await spawn(start).catch(async (error: unknown) => {
        this.hooks.close(sessionId);
        this.environments.forget(sessionId);
        await this.agents.unstarted(sessionId);
        throw error;
      });
      this.endedByTurn.delete(sessionId);
      await this.status.keepStarted(queued);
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
    await this.conversations.requireStartable(session);
    return {
      taskId: session.taskId,
      laneId: session.laneId,
      ...(await this.agents.startOf(session, lock)),
    };
  }

  public async ended(
    sessionId: string,
    exit: SessionExit | null,
  ): Promise<void> {
    const ending = await this.writer.run(sessionId, async (queued) => {
      if (this.isQuitting) {
        return { quit: true, exit: null };
      }
      this.hooks.close(sessionId);
      this.environments.forget(sessionId);
      this.reports.forget(sessionId);
      this.conversations.stopped(sessionId);
      const turnedOff = this.endedByTurn.delete(sessionId);
      const status = await this.status.exited(queued, {
        exit,
        asked: turnedOff || exit === null,
      });
      this.log.recordExit({
        sessionId,
        conversationId: (await this.writer.found(sessionId)).conversationId,
        exit,
        status,
        at: this.clock.now(),
      });
      if (turnedOff) {
        this.logger.info("the claude of a session turned off ended", {
          sessionId,
        });
        return { quit: false, exit: null };
      }
      await this.writer.write(queued, (session, at) => session.turn("off", at));
      return { quit: false, exit };
    });
    if (!ending.quit) {
      await this.agents.ended(await this.writer.found(sessionId), ending.exit);
    }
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
        await this.writer.write(queued, (found, at) => found.turn("off", at));
      }
      throw error;
    }
  }

  private async refuseIfLocked(taskId: string): Promise<void> {
    this.sessionStart.refuseIfRefused(taskId, await this.locks.lockOf(taskId));
  }

  private async turnOff(id: string): Promise<TurnedSession> {
    const { taskId } = await this.writer.change(id, (found, at) => {
      this.endedByTurn.add(id);
      return found.turn("off", at);
    });
    const reaped = await this.processes.reapOwner({ kind: "session", id });
    return { taskId, gone: !reaped.includes("unconfirmed") };
  }
}
