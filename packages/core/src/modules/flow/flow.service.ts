import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowTarget } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
import type { LaunchLabels } from "@repo/core/modules/flow/domain/flow/flow-label.types";
import type {
  FlowLaunch,
  NewFlowLevel,
  FlowRef,
  FrozenScript,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  MergeReport,
  OpenVersionChoice,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import type { ToolTrustRules } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import type {
  VariantKept,
  VariantSetAside,
  VariantsReady,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import type { StepAddition } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
/* oxlint-disable max-lines -- the flow facade crossed 500 lines when the beta bundle joined openAsks (#497) to the lifecycle stack (#512); splitting the facade waits for its own design */
import {
  FlowToolTrustDomainService,
  type TrustedFlowName,
} from "@repo/core/modules/flow/domain/services/flow-tool-trust/flow-tool-trust.domain-service";
import {
  LaunchNoteDomainService,
  type LaunchNoteInput,
} from "@repo/core/modules/flow/domain/services/launch-note/launch-note.domain-service";
import type { ChildRunStart } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import {
  FlowCatalogService,
  type WatchCatalogOptions,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowChangesService } from "@repo/core/modules/flow/services/flow-changes/flow-changes.service";
import {
  type ConversationsView,
  type FlowConversationStart,
  FlowConversationsService,
  type ToolConversationStart,
} from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
import {
  FlowKeptRunService,
  type ScriptBegan,
} from "@repo/core/modules/flow/services/flow-kept-run/flow-kept-run.service";
import {
  FlowLaneRemakeService,
  type LaneMaker,
} from "@repo/core/modules/flow/services/flow-lane-remake/flow-lane-remake.service";
import {
  FlowLaunchService,
  type TaskLabelsReader,
} from "@repo/core/modules/flow/services/flow-launch/flow-launch.service";
import {
  FlowLeftConflictService,
  type LeftConflictInput,
  type TaskLeftConflict,
} from "@repo/core/modules/flow/services/flow-left-conflict/flow-left-conflict.service";
import {
  FlowMergeChoiceService,
  type VersionChoice,
  type VersionChoiceOutcome,
  type VersionWritten,
} from "@repo/core/modules/flow/services/flow-merge-choice/flow-merge-choice.service";
import {
  FlowNewService,
  type NewFlowTargetInput,
} from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import {
  FlowRunArchiveService,
  type PutRunsAwayOptions,
  type UnfinishedRunNeeds,
} from "@repo/core/modules/flow/services/flow-run-archive/flow-run-archive.service";
import { FlowRunCodeService } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.service";
import type {
  VariantCarry,
  VariantsCarried,
} from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.types";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import {
  type FlowRunChange,
  FlowRunNoticeService,
  type WatchRunsOptions,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import {
  FlowRunStopService,
  type ScriptStop,
  type LaneSteps,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import type {
  AwaitsScriptInput,
  FlowRunStepRead,
  FlowRunView,
  FlowStepOf,
  OpenAskView,
  OutputRefresher,
  PlayedStep,
  RunningStep,
  RunStanding,
  RunStepInput,
  FlowCostStep,
  SessionPlayView,
  StepPlayPlace,
  StepsOfRunView,
  TaskRunView,
  VariantFolderView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import {
  FlowScriptStepService,
  type ScriptStepEndInput,
} from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowSessionStartService } from "@repo/core/modules/flow/services/flow-session-start/flow-session-start.service";
import {
  FlowStartCheckService,
  type McpSignInStart,
  type PreparedStart,
  type TaskStartInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type {
  ExpandInput,
  FlowStart,
  NextStepInput,
  ReplyEndedInput,
  SignInFlowInput,
  TrustFlowInput,
  StartedLaunch,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import {
  FlowStepAnswerService,
  type RelayedAnswerInput,
  type RelayOutcome,
} from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import {
  FlowStepFailureService,
  type StepFailure,
} from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowStepHandoverService } from "@repo/core/modules/flow/services/flow-step-handover/flow-step-handover.service";
import {
  type EnterOutputInput,
  FlowStepOutputService,
} from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import {
  FlowStepTestService,
  type StepTestTrustInput,
  type StepTestPlan,
  type StepTestTarget,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
import {
  FlowSuggestService,
  type SuggesterInput,
} from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
import {
  type ComingBack,
  type FlowTasks,
  FlowTaskTurnService,
} from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import {
  FlowToolCheckService,
  type CodeCame,
  type TaskFolder,
} from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import {
  FlowVariantStepService,
  type VariantOutcomeInput,
} from "@repo/core/modules/flow/services/flow-variant-step/flow-variant-step.service";
import {
  type LaunchScriptPlace,
  LaunchScriptService,
} from "@repo/core/modules/flow/services/launch-script/launch-script.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import type {
  LaunchableFlows,
  LaunchableInput,
} from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";
import {
  type NamedFlow,
  type NamedFlowAsk,
  type NamedFlowPlace,
  NamedFlowService,
} from "@repo/core/modules/flow/services/named-flow/named-flow.service";
import { TaskScriptsService } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type NewSessionInput,
  SessionService,
} from "@repo/core/modules/session/session.service";
import type { BroughtFile } from "@repo/core/modules/worktree/worktree.service";

export { FLOW_FORMAT } from "@repo/core/modules/flow/domain/flow/flow-format.catalog";
export type { GivenValues } from "@repo/core/modules/flow/domain/flow/tool-step.types";
export { LANE_GONE } from "@repo/core/modules/flow/domain/flow/lane-failure.catalog";
export type {
  KeepRule,
  LaneFailure,
  LanesToMake,
  VariantStep,
  VariantKept,
  VariantPlace,
  VariantSetAside,
  VariantsReady,
} from "@repo/core/modules/flow/domain/flow/variant.types";
export type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
export type { FlowConversationPurpose } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
export type {
  FlowCopySource,
  FlowTarget,
} from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
export type {
  ConversationsView,
  FlowConversationView,
  ToolConversationView,
} from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
export type {
  NamedFlow,
  NamedFlowAsk,
  NamedFlowPlace,
} from "@repo/core/modules/flow/services/named-flow/named-flow.service";
export type { InputFault } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
export type { OpenVersionChoice } from "@repo/core/modules/flow/domain/flow/merge.types";
export type {
  VersionChoice,
  VersionChoiceOutcome,
  VersionWritten,
} from "@repo/core/modules/flow/services/flow-merge-choice/flow-merge-choice.service";
export type { TaskLeftConflict } from "@repo/core/modules/flow/services/flow-left-conflict/flow-left-conflict.service";
export type { VariantsCarried };
export type { VariantOutcomeInput } from "@repo/core/modules/flow/services/flow-variant-step/flow-variant-step.service";
export type {
  Flow,
  FlowChoices,
  FlowLaunch,
  FlowLaunchFrom,
  FlowInput,
  FlowLevel,
  FlowRef,
  FrozenScript,
  InputValue,
  ItemValue,
  NewFlowLevel,
  RunStatus,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
export type {
  FlowRunChange,
  WatchRunsOptions,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
export type {
  FlowCostStep,
  FlowRunStepRead,
  FlowRunScriptStepView,
  FlowRunSkillStepView,
  FlowRunStepView,
  FlowRunView,
  FlowStepOf,
  OpenAskView,
  OutputRefresher,
  SessionPlayView,
  TaskRunStepView,
  TaskRunView,
  VariantFolderView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
export type { StepAddition } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
export type { OutputsByStep } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
export type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
export type { EnterOutputInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
export type { SuggesterInput } from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
export type {
  StepTestFrom,
  StepTestPlan,
  StepTestTarget,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
export type { ScriptStepEndInput } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
export type { ShownTool } from "@repo/core/modules/tool/tool.service";
export type {
  McpSignInStart,
  PreparedStart,
  StartCheck,
  StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
export type { StartFlowTrust } from "@repo/core/modules/flow/services/flow-tool-trust/flow-tool-trust.service";
export type { StartTools } from "@repo/core/modules/flow/services/start-tools/start-tools.service";
export type { ShownFlowTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
export type {
  ExpandInput,
  FlowStart,
  NextStepInput,
  ReplyEndedInput,
  SignInFlowInput,
  TrustFlowInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";

@Injectable()
export class FlowService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly launches: FlowLaunchService,
    private readonly launchScripts: LaunchScriptService,
    private readonly launchTools: LaunchToolsService,
    private readonly notice: FlowRunNoticeService,
    private readonly catalog: FlowCatalogService,
    private readonly recovery: FlowRunRecoveryService,
    private readonly keptRuns: FlowKeptRunService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly startCheck: FlowStartCheckService,
    private readonly queue: FlowRunQueueService,
    private readonly stepOutputs: FlowStepOutputService,
    private readonly taskTurns: FlowTaskTurnService,
    private readonly suggesters: FlowSuggestService,
    private readonly control: FlowRunControlService,
    private readonly stops: FlowRunStopService,
    private readonly reads: FlowRunReadService,
    private readonly answers: FlowStepAnswerService,
    private readonly newFlows: FlowNewService,
    private readonly flowChanges: FlowChangesService,
    private readonly flowConversations: FlowConversationsService,
    private readonly stepTests: FlowStepTestService,
    private readonly handover: FlowStepHandoverService,
    private readonly sessionStarts: FlowSessionStartService,
    private readonly variantSteps: FlowVariantStepService,
    private readonly failures: FlowStepFailureService,
    private readonly taskScripts: TaskScriptsService,
    private readonly launchNotes: LaunchNoteDomainService,
    private readonly conflicts: FlowLeftConflictService,
    private readonly mergeChoices: FlowMergeChoiceService,
    private readonly code: FlowRunCodeService,
    private readonly archives: FlowRunArchiveService,
    private readonly toolTrusts: FlowToolTrustDomainService,
    private readonly toolChecks: FlowToolCheckService,
    private readonly namedFlows: NamedFlowService,
    private readonly laneRemakes: FlowLaneRemakeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public endLaneSessions(lanes: LaneSteps): Promise<void> {
    return this.stops.laneSessionsEnded(lanes);
  }

  public async isOver(runId: string): Promise<boolean> {
    return (await this.runs.getById(runId))?.isOver() ?? true;
  }

  public async onApplicationBootstrap(): Promise<void> {
    await this.runs.hideStoredSecrets().catch((error: unknown) => {
      this.logger.warn("the secret values of older flow runs stay stored", {
        error,
      });
    });
    try {
      await this.code.recovered();
      for (const runId of await this.recovery.unfinished()) {
        await this.recovery.recovered(runId);
      }
    } finally {
      this.archives.recovered();
    }
  }

  public watchCatalog(
    options: WatchCatalogOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.catalog.watch(options);
  }

  public list(input: Omit<LaunchableInput, "from">): Promise<LaunchableFlows> {
    return this.catalog.launchable({ ...input, from: "base" });
  }

  public changeTargetOf(id: string): Promise<FlowTarget> {
    return this.flowChanges.targetOf(id);
  }

  public newTargetOf(input: NewFlowTargetInput): Promise<FlowTarget> {
    return this.newFlows.targetOf(input);
  }

  public conversationFolderReady(
    target: Pick<FlowTarget, "dir">,
  ): Promise<void> {
    return this.flowConversations.folderReady(target);
  }

  public conversationStarted(start: FlowConversationStart): Promise<void> {
    return this.flowConversations.started(start);
  }

  public toolConversationStarted(start: ToolConversationStart): Promise<void> {
    return this.flowConversations.toolStarted(start);
  }

  public personalFolder(): string {
    return this.flowConversations.personalFolder();
  }

  public conversations(): Promise<ConversationsView> {
    return this.flowConversations.everyKind();
  }

  public toolOfConversation(
    taskId: string,
  ): ReturnType<FlowConversationsService["toolOf"]> {
    return this.flowConversations.toolOf(taskId);
  }

  public conversationOf(
    taskId: string,
  ): ReturnType<FlowConversationsService["of"]> {
    return this.flowConversations.of(taskId);
  }

  public conversationLevelOf(taskId: string): Promise<NewFlowLevel | null> {
    return this.flowConversations.levelOf(taskId);
  }

  public withoutStepMarker(message: string): string {
    return new StepDoneMarkerVO({ message }).withoutMarker();
  }

  public stepAddition(): StepAddition {
    return this.launches.addition();
  }

  public stepTestOf(target: StepTestTarget): Promise<StepTestPlan | null> {
    return this.stepTests.planOf(target);
  }

  public prepareStepTest(
    target: StepTestTarget,
  ): Promise<PrepareStepTestResponseDto | null> {
    return this.stepTests.prepare(target);
  }

  public trustStepTest(input: StepTestTrustInput): Promise<number> {
    return this.stepTests.trust(input);
  }

  public expand(input: ExpandInput): Promise<FlowLaunch | null> {
    return this.launches.expand(input);
  }

  public previewed(input: ExpandInput): Promise<FlowLaunch | null> {
    return this.launches.previewed(input);
  }

  public readTaskLabelsWith(read: TaskLabelsReader): void {
    this.launches.readTaskLabelsWith(read);
  }

  public async prepare(input: ExpandInput): Promise<PreparedStart> {
    const launch = await this.expand(input);
    return launch === null
      ? this.startCheck.prepareTask(await this.byHand(input))
      : this.startCheck.prepare(launch);
  }

  public hasLaunchScript(place: LaunchScriptPlace): Promise<boolean> {
    return this.launchScripts.isAt(place);
  }

  public async signIn({
    server,
    ...input
  }: SignInFlowInput): Promise<McpSignInStart> {
    return this.startCheck.signIn({ launch: await this.expand(input), server });
  }

  public async signInSettled({
    server,
    ...input
  }: SignInFlowInput): Promise<boolean> {
    const launch = await this.expand(input);
    return this.startCheck.signInSettled({ launch, server });
  }

  public async trust({
    questions,
    tools = [],
    flowTrusts = [],
    ...input
  }: TrustFlowInput): Promise<number> {
    const launch = await this.expand(input);
    return launch === null
      ? this.startCheck.trustTask({
          ...(await this.byHand(input)),
          questions,
          shown: tools,
        })
      : this.startCheck.trust({ launch, questions, tools, flowTrusts });
  }

  private async byHand(input: ExpandInput): Promise<TaskStartInput> {
    const [launchScript, tools] = await Promise.all([
      this.launchScripts.of(input),
      this.launchTools.byHand(input),
    ]);
    return { agent: input.agent ?? null, launchScript, tools };
  }

  public async toolRulesOf(
    sessionId: string,
    tool: string,
  ): Promise<ToolTrustRules> {
    const run = await this.runs.bySessionId(sessionId);
    const isPlaying = (run?.playedBy(sessionId) ?? null) !== null;
    return this.toolChecks.rulesOf(isPlaying ? run : null, tool);
  }

  public async stepToolRulesOf(
    runId: string,
    tool: string,
  ): Promise<ToolTrustRules> {
    return this.toolChecks.rulesOf(await this.runs.getById(runId), tool);
  }

  public codeComes(taskId: string): Promise<CodeCame> {
    return this.toolChecks.codeComes(taskId);
  }

  public toolsCompared(place: TaskFolder): Promise<void> {
    return this.toolChecks.beforeUse(place);
  }

  public trustedFlowOf(script: string): TrustedFlowName | null {
    return this.toolTrusts.flowOf(script);
  }

  public broughtIn(launch: FlowLaunch): BroughtFile[] {
    return this.taskScripts.filesIn(launch.flow);
  }

  public broughtOf(taskId: string): Promise<BroughtFile[]> {
    return this.taskScripts.filesOf(taskId);
  }

  public launchNote(input: LaunchNoteInput): string {
    return this.launchNotes.noteOf(input);
  }

  public async launchNoteOf(
    taskId: string,
    told: Omit<LaunchNoteInput, "flow">,
  ): Promise<string | null> {
    const [launched] = await this.runs.ofTasks([taskId]);
    return launched === undefined
      ? null
      : this.launchNotes.noteOf({ ...told, flow: launched.snapshot });
  }

  public createSession(
    session: NewSessionInput,
    started: StartedLaunch,
  ): Promise<FlowStart> {
    return this.sessionStarts.created(session, started);
  }

  public run(sessionId: string): Promise<FlowRunView | null> {
    return this.reads.run(sessionId);
  }

  public startLabelsOf({ labels, ref }: FlowLaunch): LaunchLabels | null {
    return labels.length === 0 ? null : { name: ref.name, labels };
  }

  public playsOf(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, SessionPlayView>> {
    return this.reads.playsOf(sessionIds);
  }

  public costStepsOf(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, FlowCostStep>> {
    return this.reads.costStepsOf(sessionIds);
  }

  public childRunsOf(
    taskId: string,
  ): Promise<ReadonlyMap<string, ChildRunStart>> {
    return this.reads.childRunsOf(taskId);
  }

  public flowNamesOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    return this.reads.flowNamesOf(taskIds);
  }

  public taskRuns(taskIds: readonly string[]): Promise<TaskRunView[]> {
    return this.reads.taskRuns(taskIds);
  }

  public variantFolders(taskId: string): Promise<VariantFolderView[]> {
    return this.reads.variantFolders(taskId);
  }

  public openAsks(taskId: string): Promise<OpenAskView[]> {
    return this.reads.openAsks(taskId);
  }

  public openQuestionsOf(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    return this.reads.openQuestionsOf(taskIds);
  }

  public idOf(ref: FlowRef): string {
    return this.catalog.idOf(ref);
  }

  public named(
    place: NamedFlowPlace,
    asks: readonly NamedFlowAsk[],
  ): Promise<NamedFlow[]> {
    return this.namedFlows.of(place, asks);
  }

  public stepsOfRun(runId: string): Promise<StepsOfRunView | null> {
    return this.reads.stepsOfRun(runId);
  }

  public refresher(
    input: RunStepInput & { key: string },
  ): Promise<OutputRefresher | null> {
    return this.reads.refresher(input);
  }

  public putRunsAway(
    taskId: string,
    options: PutRunsAwayOptions,
  ): Promise<boolean> {
    return this.archives.putAway(taskId, options);
  }

  public bringRunsBack(taskId: string, signal: AbortSignal): Promise<boolean> {
    return this.archives.bringBack(taskId, signal);
  }

  public reopensSession(sessionId: string): Promise<boolean> {
    return this.archives.reopens(sessionId);
  }

  public unfinishedRunNeeds(taskId: string): Promise<UnfinishedRunNeeds> {
    return this.archives.needsOf(taskId);
  }

  public stopsScriptsWith(stop: ScriptStop): void {
    this.stops.stopsScriptsWith(stop);
  }

  public makesLanesWith(make: LaneMaker): void {
    this.laneRemakes.makesLanesWith(make);
  }

  public carriesVariantsWith(carry: VariantCarry): void {
    this.code.carriesVariantsWith(carry);
  }

  public codeKept(played: { runId: string; seq: number }): Promise<void> {
    return this.code.kept(played);
  }

  public tellsBegunScriptsWith(began: ScriptBegan): void {
    this.keptRuns.tellsBegunScriptsWith(began);
  }

  public tasksOfKeptRuns(): string[] {
    return this.keptRuns.taskIds();
  }

  public keptRunsGoOn(): Promise<void> {
    return this.keptRuns.goOn();
  }

  public isQuitting(): boolean {
    return this.sessions.isQuitting();
  }

  public runStep(input: RunStepInput): Promise<FlowRunStepRead | null> {
    return this.reads.runStep(input);
  }

  public placeOfStep(input: RunStepInput): Promise<StepPlayPlace | null> {
    return this.reads.placeOfStep(input);
  }

  public awaitsScript(input: AwaitsScriptInput): Promise<boolean> {
    return this.reads.awaitsScript(input);
  }

  public trailOf(input: RunStepInput): Promise<string[]> {
    return this.reads.trailOf(input);
  }

  public standingOf(runId: string): Promise<RunStanding | null> {
    return this.reads.standingOf(runId);
  }

  public waitsOnFailedStep(runId: string): Promise<boolean> {
    return this.reads.waitsOnFailedStep(runId);
  }

  public itemLabelOf(played: PlayedStep): Promise<string | null> {
    return this.reads.itemLabelOf(played);
  }

  public enterOutput(input: EnterOutputInput): Promise<boolean> {
    return this.stepOutputs.entered(input);
  }

  public waitsForTasksWith(comingBack: ComingBack): void {
    this.taskTurns.waitsForTasksWith(comingBack);
  }

  public turnTasksWith(tasks: FlowTasks): void {
    this.taskTurns.turnTasksWith(tasks);
  }

  public rerunStep(input: RunStepInput): Promise<StepTarget | null> {
    return this.stepOutputs.rerun(input);
  }

  public oneMoreRound(input: RunStepInput): Promise<StepTarget | null> {
    return this.stepOutputs.oneMoreRound(input);
  }

  public suggester(input: SuggesterInput): Promise<FrozenScript | null> {
    return this.suggesters.suggester(input);
  }

  public openAsksAgain(taskId: string): Promise<void> {
    return this.answers.openedAgain(taskId);
  }

  public relayAnswer(input: RelayedAnswerInput): Promise<RelayOutcome> {
    return this.answers.relayed(input);
  }

  public notifyFailed(input: RunStepInput): Promise<boolean> {
    return this.answers.notifyFailed(input);
  }

  public scriptStepEnded(input: ScriptStepEndInput): Promise<void> {
    return this.queued(input.runId, () => this.scriptSteps.ended(input));
  }

  public stepFailed(input: StepFailure): Promise<void> {
    return this.failures.failed(input);
  }

  public sessionTurnedOff(sessionId: string): Promise<void> {
    return this.failures.sessionEnded(sessionId, null);
  }

  public variantsReady(
    input: VariantOutcomeInput<VariantsReady>,
  ): Promise<boolean> {
    return this.queued(input.runId, () => this.variantSteps.ready(input));
  }

  public variantSetAside(
    input: VariantOutcomeInput<VariantSetAside>,
  ): Promise<void> {
    return this.queued(input.runId, () => this.variantSteps.setAside(input));
  }

  public async variantKept(
    input: VariantOutcomeInput<VariantKept>,
  ): Promise<void> {
    await this.queued(input.runId, () => this.variantSteps.kept(input));
    if (input.outcome.kind === "kept") {
      await this.stops.leftSessionsEnded(input);
    }
  }

  public lanesMerged(input: VariantOutcomeInput<MergeReport>): Promise<void> {
    return this.queued(input.runId, () => this.variantSteps.merged(input));
  }

  public chooseVersion(
    asked: VersionChoice,
    write: (choice: OpenVersionChoice) => Promise<VersionWritten>,
  ): Promise<VersionChoiceOutcome> {
    return this.mergeChoices.chosen(asked, write);
  }

  public leftConflicts(taskId: string): Promise<TaskLeftConflict[]> {
    return this.conflicts.ofTask(taskId);
  }

  public whileNothingPlays<T>(
    input: LeftConflictInput,
    work: () => Promise<T>,
  ): Promise<T | null> {
    return this.conflicts.whileNothingPlays(input, work);
  }

  public stepOf(sessionId: string, seq: number): Promise<FlowStepOf | null> {
    return this.reads.stepOf(sessionId, seq);
  }

  public movedOnFrom(sessionId: string): Promise<boolean> {
    return this.reads.movedOnFrom(sessionId);
  }

  public tellsFailureOf(sessionId: string, at: Date): Promise<boolean> {
    return this.reads.tellsFailureOf(sessionId, at);
  }

  public stepPlayedBy(sessionId: string): Promise<RunningStep | null> {
    return this.reads.stepPlayedBy(sessionId);
  }

  public async next({
    sessionId,
    fromStep,
  }: NextStepInput): Promise<FlowRunView> {
    const found = await this.runs.bySessionId(sessionId);
    if (found === null) {
      throw new ArgumentInvalidException("this session runs no flow", {
        metadata: { sessionId },
      });
    }
    return this.queued(found.id, () =>
      this.handover.next({ sessionId, fromStep }),
    );
  }

  public async replyEnded({
    sessionId,
    lastAssistantMessage,
    stepIndex,
  }: ReplyEndedInput): Promise<boolean> {
    const found =
      stepIndex === null ? null : await this.runs.bySessionId(sessionId);
    if (found === null || stepIndex === null) {
      return false;
    }
    const marker = new StepDoneMarkerVO({
      message: lastAssistantMessage,
    }).isSignalled();
    return this.queued(found.id, () =>
      this.handover.replyEnded({
        sessionId,
        emittedFor: stepIndex,
        marker,
      }),
    );
  }

  public async workStarted(
    sessionId: string,
    stepIndex: number | null,
  ): Promise<boolean> {
    const found =
      stepIndex === null ? null : await this.runs.bySessionId(sessionId);
    if (found === null || stepIndex === null) {
      return false;
    }
    return this.queued(found.id, () =>
      this.handover.workStarted(sessionId, stepIndex),
    );
  }

  public unfinishedTaskIds(): Promise<string[]> {
    return this.recovery.unfinishedTaskIds();
  }

  public forgetRunsOf(taskId: string): Promise<void> {
    return this.recovery.forgetRunsOf(taskId);
  }

  public watchRuns(options: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    return this.notice.watch(options);
  }

  private queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    return this.queue.queued(runId, work);
  }
}
