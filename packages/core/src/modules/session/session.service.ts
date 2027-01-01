import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import {
  type LockedFolders,
  type NewSessionInput,
  NO_LOCKED_FOLDER,
  type SessionStart,
  type SessionStartInput,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
import type { WorkflowPhase } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";
import type { SessionEventMoment } from "@repo/core/modules/session/domain/session-event/session-event.types";
import {
  type FirstStart,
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
  type ConversationHistory,
  ConversationHistoryService,
} from "@repo/core/modules/session/services/conversation-history/conversation-history.service";
import {
  SessionAgentService,
  type SessionSkillFiles,
} from "@repo/core/modules/session/services/session-agent/session-agent.service";
import {
  type CommandChannel,
  type CommandChannelInput,
  SessionCommandChannelService,
} from "@repo/core/modules/session/services/session-command-channel/session-command-channel.service";
import type {
  ConversationBroughtBack,
  DownloadedConversations,
} from "@repo/core/modules/session/services/session-conversation-bring-back/session-conversation-bring-back.service";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionCopyService } from "@repo/core/modules/session/services/session-copy/session-copy.service";
import {
  SessionEnvironmentService,
  type SessionTools,
} from "@repo/core/modules/session/services/session-environment/session-environment.service";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  type SessionGestures,
  SessionGestureService,
} from "@repo/core/modules/session/services/session-gesture/session-gesture.service";
import {
  type HookAnswersInput,
  SessionHookAnswersService,
} from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
import { SessionMessageService } from "@repo/core/modules/session/services/session-message/session-message.service";
import { SessionOpeningService } from "@repo/core/modules/session/services/session-opening/session-opening.service";
import { SessionProgramService } from "@repo/core/modules/session/services/session-program/session-program.service";
import { SessionPromptService } from "@repo/core/modules/session/services/session-prompt/session-prompt.service";
import {
  type SessionConversationView,
  SessionRecordService,
  type SessionRecordView,
} from "@repo/core/modules/session/services/session-record/session-record.service";
import {
  type PersonAwaited,
  type SessionModes,
  type SessionRights,
  SessionRightsService,
} from "@repo/core/modules/session/services/session-rights/session-rights.service";
import { SessionScreenService } from "@repo/core/modules/session/services/session-screen/session-screen.service";
import { SessionStatusReportService } from "@repo/core/modules/session/services/session-status-report/session-status-report.service";
import {
  type SessionStatusChanges,
  SessionStatusService,
  type WatchStatusesOptions,
} from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionStorageService } from "@repo/core/modules/session/services/session-storage/session-storage.service";
import {
  type SessionTitleChange,
  SessionTitleService,
  type WatchTitlesOptions,
} from "@repo/core/modules/session/services/session-title/session-title.service";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import {
  type ArchivedSessionView,
  type SessionCaller,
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
  PersonAwaited,
  SessionCaller,
  SessionConversationView,
  SessionExit,
  SessionPlace,
  SessionRecordView,
  SessionRights,
  SessionState,
  SessionStatus,
  SessionStatusChanges,
  SessionTools,
  SessionView,
  StepStart,
};

export {
  type ChangedConversation,
  type HeardConversation,
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
  type SessionConversationPlace,
  type SessionEffort,
  type SessionPermissionMode,
  SKILL_CALLERS,
  type SkillCaller,
} from "@repo/core/modules/session/domain/session/session.types";

export type {
  NewSession,
  NewSessionInput,
  SessionStart,
  TaskLock,
} from "@repo/core/modules/session/domain/services/session-start/session-start.types";
export type { AwaitedAnswer } from "@repo/core/modules/session/services/session-status/session-status.service";
export type { SessionGestures } from "@repo/core/modules/session/services/session-gesture/session-gesture.service";
export {
  type CommandActor,
  commandActorKeyOf,
} from "@repo/core/modules/session/domain/session/command-actor.types";
export type { ActorArrival } from "@repo/core/modules/session/services/session-hook-answers/session-hook-answers.service";
export type {
  FlowCheckVerdict,
  OnToolArrival,
  ToolArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
export type { SessionToolGrant } from "@repo/core/modules/session/services/session-environment/session-environment.service";
export {
  AGENT_BEFORE_NAMES,
  AGENT_DEFAULT_MODEL,
  AGENT_NAMES,
  type AgentName,
} from "@repo/core/modules/session/domain/session/agent.catalog";
export { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";

@Injectable()
export class SessionService implements OnApplicationBootstrap {
  public constructor(
    private readonly providers: AgentProviderService,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly opening: SessionOpeningService,
    private readonly writer: SessionWriteService,
    private readonly status: SessionStatusService,
    private readonly hookAnswers: SessionHookAnswersService,
    private readonly log: SessionEventLogService,
    private readonly conversations: SessionConversationService,
    public readonly kept: SessionCopyService,
    private readonly history: ConversationHistoryService,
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
    private readonly rights: SessionRightsService,
    private readonly gestures: SessionGestureService,
    private readonly messages: SessionMessageService,
    public readonly storage: SessionStorageService,
  ) {}

  public onApplicationBootstrap(): Promise<void> {
    return this.opening.turnEveryOff();
  }

  public answerHooksWith(answers: HookAnswersInput): void {
    this.hookAnswers.answerHooksWith(answers);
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
    this.opening.lockWith(locks);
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
    const agent = session.agent ?? (await this.agents.defaultAgent());
    if (step === null) {
      this.agents.requireSessionsOf(agent);
    }
    return this.opening.create({ ...session, agent }, step);
  }

  public forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, SessionView[]>> {
    return this.views.forTasks(taskIds);
  }

  public busyIn(taskId: string): Promise<SessionView | null> {
    return this.views.busyIn(taskId);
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
    this.kept.bringBackFrom(downloads);
  }

  public conversationHistory(): ConversationHistory {
    return this.history;
  }

  public firstPromptOf(taskId: string): Promise<string | null> {
    return this.prompts.firstPromptOf(taskId);
  }

  public unstartedTaskIds(): Promise<string[]> {
    return this.writer.unstartedTaskIds();
  }

  public forgetUnstarted(taskId: string): Promise<void> {
    return this.writer.forgetUnstarted(taskId);
  }

  public async titleOf(sessionId: string): Promise<string | null> {
    return (await this.sessions.getById(sessionId))?.title ?? null;
  }

  public titlesOf(sessionIds: readonly string[]): Promise<Map<string, string>> {
    return this.views.titlesOf(sessionIds);
  }

  public async wordings(): Promise<SessionWording[]> {
    return (await this.sessions.findAll()).map((session) => session.wording);
  }

  public callerOf(sessionId: string): Promise<SessionCaller | null> {
    return this.views.callerOf(sessionId);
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

  public turn(id: string, state: SessionState): Promise<TurnedSession> {
    return this.opening.turn(id, state);
  }

  public stop(id: string): Promise<{ stillOn: boolean }> {
    return this.programs.stop(id);
  }

  public startStep(
    fromSessionId: string,
    input: StepSessionInput,
  ): Promise<SessionView> {
    return this.opening.startStep(fromSessionId, input);
  }

  public continueStep(sessionId: string, prompt: string): Promise<void> {
    return this.opening.continueStep(sessionId, prompt);
  }

  public bringConversationBack(sessionId: string): Promise<void> {
    return this.kept.bringBack(sessionId);
  }

  public canContinue(sessionId: string): Promise<boolean> {
    return this.conversations.continuable(sessionId);
  }

  public limitTokens(sessionId: string, tokens: number): void {
    this.usage.limit(sessionId, tokens);
  }

  public firstStartOf(sessionId: string): Promise<FirstStart> {
    return this.opening.firstStartOf(sessionId);
  }

  public taskToStart(sessionId: string): Promise<string | null> {
    return this.writer.taskToStart(sessionId);
  }

  public isLeaving(sessionId: string): boolean {
    return this.programs.isLeaving(sessionId);
  }

  public isLive(sessionId: string): boolean {
    return this.programs.isLive(sessionId);
  }

  public async rename(id: string, title: string): Promise<void> {
    await this.writer.change(id, (session, at) => session.rename(title, at));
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

  public markRead(sessionId: string): Promise<void> {
    return this.status.markRead(sessionId);
  }

  public typing(): SessionMessageService {
    return this.messages;
  }

  public rightsOf(sessionId: string): Promise<SessionRights | null> {
    return this.rights.rightsOf(sessionId, this.opening.folders);
  }

  public gesturesOf(sessionId: string): SessionGestures {
    return this.gestures.of(sessionId);
  }

  public modes(): SessionModes {
    return this.rights;
  }

  public awaitPerson(awaited: PersonAwaited): Promise<void> {
    return this.rights.awaitPerson(awaited);
  }

  public personAnswered(sessionId: string): Promise<void> {
    return this.rights.personAnswered(sessionId);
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
}
