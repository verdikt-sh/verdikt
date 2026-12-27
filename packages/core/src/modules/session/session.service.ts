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
import { AGENTS } from "@repo/core/modules/session/domain/session/agent.catalog";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  type FirstStart,
  isBusy,
  type SessionConversation,
  type SessionExit,
  type SessionState,
  type SessionStatus,
  type SessionWording,
  type StatusReportState,
  type StepSessionInput,
  type StepStart,
  type TurnedSession,
  type WorkflowEnd,
  type WorkflowEndInput,
  type WorkflowPhasesOf,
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
import {
  type ConversationBroughtBack,
  type DownloadedConversations,
  SessionConversationBringBackService,
} from "@repo/core/modules/session/services/session-conversation-bring-back/session-conversation-bring-back.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import {
  SessionEnvironmentService,
  type SessionTools,
} from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  type HookAnswersInput,
  SessionHookAnswersService,
} from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionProgramService } from "@repo/core/modules/session/services/session-program/session-program.service";
import { SessionPromptService } from "@repo/core/modules/session/services/session-prompt/session-prompt.service";
import {
  type SessionConversationView,
  SessionRecordService,
  type SessionRecordView,
} from "@repo/core/modules/session/services/session-record/session-record.service";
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
  type SessionPlace,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

export type {
  ConversationBroughtBack,
  DownloadedConversations,
  SessionConversationView,
  SessionExit,
  SessionPlace,
  SessionRecordView,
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
export type {
  FlowCheckVerdict,
  OnToolArrival,
  ToolArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
export type { SessionToolGrant } from "@repo/core/modules/session/services/session-environment/session-environment.service";
export {
  AGENT_DEFAULT_MODEL,
  AGENT_NAMES,
  type AgentName,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";
export { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

export interface SessionCaller {
  taskId: string;
  laneId: string | null;
  agent: string;
}

@Injectable()
export class SessionService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;
  private locks: LockedFolders = NO_LOCKED_FOLDER;

  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly sessionStart: SessionStartDomainService,
    private readonly clock: ClockService,
    private readonly writer: SessionWriteService,
    private readonly status: SessionStatusService,
    private readonly hookAnswers: SessionHookAnswersService,
    private readonly log: SessionEventLogService,
    private readonly conversations: SessionConversationService,
    private readonly broughtBack: SessionConversationBringBackService,
    private readonly programs: SessionProgramService,
    private readonly titles: SessionTitleService,
    private readonly prompts: SessionPromptService,
    private readonly reports: SessionStatusReportService,
    private readonly screens: SessionScreenService,
    private readonly records: SessionRecordService,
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
    this.hookAnswers.answerHooksWith(answers);
    if (answers.outputs !== undefined) {
      this.agents.outputsWith(answers.outputs);
    }
  }

  public outputRefusal(output: { key: string; value: string }): string | null {
    return this.hookAnswers.stepOutputRefusal(output);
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

  public workflowScriptPathOf(stepRunId: string): string {
    return this.workflowRuns.scriptPathOf(stepRunId);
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
      ...session,
      conversationId: randomUUID(),
      at: this.clock.now(),
    });
    if (step !== null) {
      await this.conversations.prepareStep(created, step);
    }
    await this.writer.add(created, () => this.refuseIfLocked(created.taskId));
    this.titles.ask(created, session.taskTitled).catch((error: unknown) => {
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

  public async busyIn(taskId: string): Promise<SessionView | null> {
    const sessions = (await this.forTasks([taskId])).get(taskId) ?? [];
    return sessions.find(({ status }) => isBusy(status)) ?? null;
  }

  public busyAmong(places: readonly SessionPlace[]): Promise<Set<string>> {
    return this.views.busyAmong(places);
  }

  public countsFor(taskIds: readonly string[]): Promise<Map<string, number>> {
    return this.views.countsFor(taskIds);
  }

  public conversationsOf(taskId: string): Promise<SessionConversation[]> {
    return this.conversations.conversationsOf(taskId);
  }

  public showDownloadsOf(downloads: DownloadedConversations): void {
    this.screens.showDownloadsOf(downloads);
    this.broughtBack.bringBackFrom(downloads);
  }

  public firstPromptOf(taskId: string): Promise<string | null> {
    return this.prompts.firstPromptOf(taskId);
  }

  public async unstartedTaskIds(): Promise<string[]> {
    return (await this.sessions.findNeverStarted()).map(({ taskId }) => taskId);
  }

  public async forgetUnstarted(taskId: string): Promise<void> {
    const unstarted = await this.sessions.findNeverStarted();
    for (const session of unstarted) {
      if (session.taskId === taskId) {
        await this.sessions.delete(session);
      }
    }
  }

  public async titleOf(sessionId: string): Promise<string | null> {
    return (await this.sessions.getById(sessionId))?.title ?? null;
  }

  public async wordings(): Promise<SessionWording[]> {
    return (await this.sessions.findAll()).map((session) => session.wording);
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
      return this.programs.turnOff(id);
    }
    const session = await this.writer.run(id, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(id)).taskId);
      await this.conversations.requireKept(id);
      return this.writer.write(queued, (found, at) => found.turn("on", at));
    });
    return { taskId: session.taskId, gone: false };
  }

  public stop(id: string): Promise<{ stillOn: boolean }> {
    return this.programs.stop(id);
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
    await this.programs.turnOff(fromSessionId).catch((error: unknown) => {
      this.logger.warn("the session of the previous step stays on", {
        sessionId: fromSessionId,
        err: error,
      });
    });
    return created;
  }

  public async continueStep(sessionId: string, prompt: string): Promise<void> {
    await this.programs.turnOff(sessionId);
    await this.writer.run(sessionId, async (queued) => {
      await this.refuseIfLocked((await this.writer.found(sessionId)).taskId);
      await this.conversations.requireKept(sessionId);
      await this.writer.write(queued, (found, at) => {
        found.continueStep(prompt, at);
        return true;
      });
    });
  }

  public bringConversationBack(sessionId: string): Promise<void> {
    return this.broughtBack.bringBack(sessionId);
  }

  public canContinue(sessionId: string): Promise<boolean> {
    return this.conversations.continuable(sessionId);
  }

  public limitTokens(sessionId: string, tokens: number): void {
    this.usage.limit(sessionId, tokens);
  }

  public async firstStartOf(sessionId: string): Promise<FirstStart> {
    const session = await this.sessions.getById(sessionId);
    if (session?.awaitsFirstStart() !== true || this.isLive(sessionId)) {
      return "none";
    }
    return session.isOn() ? "awaited" : "turned-off";
  }

  public isLeaving(sessionId: string): boolean {
    return this.programs.isLeaving(sessionId);
  }

  public isLive(sessionId: string): boolean {
    return this.programs.isLive(sessionId);
  }

  public async rename(sessionId: string, title: string): Promise<void> {
    await this.writer.change(sessionId, (session, at) =>
      session.rename(title, at),
    );
  }

  public async archive(sessionId: string): Promise<void> {
    await this.programs.archive(sessionId);
    await this.screens.forget(sessionId);
  }

  public keepScreen(sessionId: string, screen: string): Promise<void> {
    return this.screens.kept(sessionId, screen);
  }

  public lastScreen(sessionId: string): Promise<string | null> {
    return this.screens.last(sessionId);
  }

  public recordsOf(taskId: string): Promise<SessionRecordView[]> {
    return this.records.ofTask(taskId);
  }

  public archivedRecords(
    alsoOf: readonly string[],
  ): Promise<SessionRecordView[]> {
    return this.records.archivedOrOf(alsoOf);
  }

  public conversationOf(
    sessionId: string,
  ): Promise<SessionConversationView | null> {
    return this.records.conversationOf(sessionId);
  }

  public conversationIn(
    sessionId: string,
    file: string,
  ): Promise<SessionConversationView | null> {
    return this.records.conversationIn(sessionId, file);
  }

  public forgetScreens(taskId: string): Promise<void> {
    return this.screens.forgetTask(taskId);
  }

  public async restore(place: SessionPlace): Promise<SessionView> {
    return this.views.viewOf(await this.writer.restore(place));
  }

  public async turnOffAll(taskId: string): Promise<void> {
    await this.writer.eachOf(taskId, (id) => this.programs.turnOff(id));
  }

  public start<T>(
    input: SessionStartInput,
    spawn: (start: SessionStart) => Promise<T>,
  ): Promise<T> {
    return this.programs.start(input, spawn);
  }

  public startOf(
    sessionId: string,
    folders: LockedFolders = NO_LOCKED_FOLDER,
  ): Promise<SessionStart> {
    return this.programs.startOf(sessionId, folders);
  }

  public ended(sessionId: string, exit: SessionExit | null): Promise<void> {
    return this.programs.ended(sessionId, exit);
  }

  public quitting(): Promise<void> {
    return this.programs.quitting();
  }

  public isQuitting(): boolean {
    return this.programs.isQuitting();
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

  private async refuseIfLocked(taskId: string): Promise<void> {
    this.sessionStart.refuseIfRefused(taskId, await this.locks.lockOf(taskId));
  }
}
