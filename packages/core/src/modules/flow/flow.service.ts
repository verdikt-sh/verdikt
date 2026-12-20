import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowLaunch,
  FrozenScript,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowExpansionDomainService,
  type StepAddition,
} from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import {
  FlowCatalogService,
  type LaunchableFlows,
  type WatchCatalogOptions,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import {
  type FlowChangeAsked,
  FlowChangesService,
  type FlowChangeTarget,
} from "@repo/core/modules/flow/services/flow-changes/flow-changes.service";
import {
  type NewFlowAsked,
  FlowNewService,
  type NewFlowTarget,
  type NewFlowTargetInput,
} from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import {
  type FlowRunChange,
  FlowRunNoticeService,
  type WatchRunsOptions,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import type {
  FlowRunStepRead,
  FlowRunView,
  FlowStepOf,
  OutputRefresher,
  RunStepInput,
  StepsOfRunView,
  TaskRunView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import {
  FlowScriptStepService,
  type ScriptStepEndInput,
} from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import {
  FlowStartCheckService,
  type McpSignInStart,
  type StartCheck,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type {
  ExpandInput,
  FlowStart,
  NextStepInput,
  ReplyEndedInput,
  SignInFlowInput,
  TrustFlowInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import {
  FlowStepAnswerService,
  type RelayedAnswerInput,
  type RelayOutcome,
} from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { FlowStepHandoverService } from "@repo/core/modules/flow/services/flow-step-handover/flow-step-handover.service";
import {
  type EnterOutputInput,
  FlowStepOutputService,
} from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import {
  FlowStepTestService,
  type StepTestPlan,
  type StepTestTarget,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
import {
  FlowSuggestService,
  type SuggesterInput,
  type SuggesterTrustInput,
} from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type NewSession,
  SessionService,
  type SessionView,
} from "@repo/core/modules/session/session.service";

export type {
  Flow,
  FlowChoices,
  FlowLaunch,
  FlowLaunchFrom,
  FlowLevel,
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
  FlowRunStepRead,
  FlowRunScriptStepView,
  FlowRunSkillStepView,
  FlowRunStepView,
  FlowRunView,
  FlowStepOf,
  OutputRefresher,
  TaskRunStepView,
  TaskRunView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
export type { StepAddition } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
export type { OutputsByStep } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
export type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
export type { EnterOutputInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
export type {
  SuggesterInput,
  SuggesterTrustInput,
} from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
export type {
  StepTestFrom,
  StepTestPlan,
  StepTestTarget,
} from "@repo/core/modules/flow/services/flow-step-test/flow-step-test.service";
export type { ScriptStepEndInput } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
export type {
  McpSignInStart,
  StartCheck,
  StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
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
    private readonly expansion: FlowExpansionDomainService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
    private readonly catalog: FlowCatalogService,
    private readonly recovery: FlowRunRecoveryService,
    private readonly scripts: FlowScriptReadService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly startCheck: FlowStartCheckService,
    private readonly queue: FlowRunQueueService,
    private readonly stepOutputs: FlowStepOutputService,
    private readonly suggesters: FlowSuggestService,
    private readonly views: FlowRunViewService,
    private readonly answers: FlowStepAnswerService,
    private readonly newFlows: FlowNewService,
    private readonly flowChanges: FlowChangesService,
    private readonly stepTests: FlowStepTestService,
    private readonly handover: FlowStepHandoverService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    for (const runId of await this.recovery.unfinished()) {
      const changed = await this.queued(runId, () =>
        this.recovery.recovered(runId),
      );
      for (const sessionId of changed) {
        this.notice.changed(sessionId);
      }
    }
  }

  public watchCatalog(
    options: WatchCatalogOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.catalog.watch(options);
  }

  public list(repoId: string): Promise<LaunchableFlows> {
    return this.catalog.launchable(repoId, "base");
  }

  public changeTargetOf(id: string): Promise<FlowChangeTarget> {
    return this.flowChanges.targetOf(id);
  }

  public newTargetOf(input: NewFlowTargetInput): Promise<NewFlowTarget> {
    return this.newFlows.targetOf(input);
  }

  public newFlowAsked(input: NewFlowAsked): Promise<void> {
    return this.newFlows.asked(input);
  }

  public flowChangeAsked(input: FlowChangeAsked): Promise<void> {
    return this.flowChanges.asked(input);
  }

  public stepAddition(): StepAddition {
    return this.expansion.addition();
  }

  public stepTestOf(target: StepTestTarget): Promise<StepTestPlan | null> {
    return this.stepTests.planOf(target);
  }

  public async expand({
    repoId,
    prompt,
    choices,
    inputs,
    from,
  }: ExpandInput): Promise<FlowLaunch | null> {
    if (!prompt.trimStart().startsWith("/")) {
      return this.refuseFilledInputs(inputs);
    }
    const { flows, origins } = await this.catalog.launchable(repoId, from);
    const flow = this.expansion.chosen({ prompt, flows });
    const origin =
      flow === null ? null : origins.get(this.catalog.idOf(flow.ref));
    if (flow === null || origin === undefined || origin === null) {
      return this.refuseFilledInputs(inputs);
    }
    const scripts = await this.scripts.frozen({ flow, origin });
    const launch = this.expansion.expanded({
      prompt,
      flows,
      choices,
      scripts,
      servers: new Map(
        origin.servers.servers.map((server) => [server.name, server]),
      ),
      filled: inputs,
    });
    return launch === null
      ? this.refuseFilledInputs(inputs)
      : { ...launch, source: origin.source };
  }

  public async prepare(input: ExpandInput): Promise<StartCheck> {
    return this.startCheck.prepare(await this.expand(input));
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

  public async trust({ questions, ...input }: TrustFlowInput): Promise<number> {
    const launch = await this.expand(input);
    return launch === null ? 0 : this.startCheck.trust({ launch, questions });
  }

  public async createSession(
    session: NewSession,
    launch: FlowLaunch,
  ): Promise<FlowStart> {
    await this.startCheck.check(launch);
    if ((await this.runs.bySessionId(session.id)) !== null) {
      throw new ArgumentInvalidException(
        "a flow run already has this session",
        {
          metadata: { sessionId: session.id },
        },
      );
    }
    const at = this.clock.now();
    const run = FlowRunAggregate.start({
      id: uuidV7(at),
      taskId: session.taskId,
      sessionId: session.id,
      ref: launch.ref,
      source: launch.source,
      snapshot: launch.flow,
      at,
    });
    await this.runs.save(run);
    await this.newFlows.launched(this.catalog.idOf(launch.ref));
    const head = run.currentStep();
    if (head === null || head.sessionId !== session.id) {
      return { session: null, flowStep: this.scriptSteps.startedHead(run, at) };
    }
    const first = this.scriptSteps.startAt(run, head.seq);
    let created: SessionView;
    try {
      created = await this.sessions.create(
        {
          ...session,
          prompt: launch.title,
          permissionMode: launch.permissionMode,
        },
        first,
      );
    } catch (error) {
      await this.runs.delete(run).catch((removal: unknown) => {
        this.logger.error("the run of a session not created stays recorded", {
          sessionId: session.id,
          err: removal,
        });
      });
      throw error;
    }
    this.notice.changed(session.id);
    this.notice.stepStarted(run, { step: head.seq, at });
    return { session: created, flowStep: null };
  }

  public async run(sessionId: string): Promise<FlowRunView | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null
      ? null
      : this.views.of(run, run.runs().stepOf(sessionId)?.seq ?? 0);
  }

  public async taskRuns(taskIds: readonly string[]): Promise<TaskRunView[]> {
    const runs = await this.runs.ofTasks(taskIds);
    return runs.map((run) => this.views.node(run, runs));
  }

  public async stepsOfRun(runId: string): Promise<StepsOfRunView | null> {
    const run = await this.runs.getById(runId);
    return run === null ? null : this.views.steps(run);
  }

  public async refresher(
    input: RunStepInput & { key: string },
  ): Promise<OutputRefresher | null> {
    const run = await this.runs.getById(input.runId);
    return run === null ? null : this.views.refresher(run, input);
  }

  public async runStep({
    runId,
    seq,
  }: RunStepInput): Promise<FlowRunStepRead | null> {
    const run = await this.runs.getById(runId);
    const step = run?.stepAt(seq) ?? null;
    if (run === null || step === null) {
      return null;
    }
    return { run: this.views.of(run, seq), seq, taskId: run.taskId };
  }

  public enterOutput(input: EnterOutputInput): Promise<boolean> {
    return this.stepOutputs.entered(input);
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

  public trustSuggester(input: SuggesterTrustInput): Promise<boolean> {
    return this.suggesters.trust(input);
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

  public async stepOf(
    sessionId: string,
    seq: number,
  ): Promise<FlowStepOf | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null ? null : this.views.stepOf(run, seq);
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
    return this.queued(found.id, async () => {
      const run = await this.runs.bySessionId(sessionId);
      if (
        run?.runs().stepOf(sessionId)?.seq !== stepIndex ||
        !run.workStarted({ seq: stepIndex, at: this.clock.now() })
      ) {
        return false;
      }
      await this.runs.save(run);
      this.notice.changed(sessionId);
      return true;
    });
  }

  public watchRuns(options: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    return this.notice.watch(options);
  }

  private queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    return this.queue.queued(runId, work);
  }

  private refuseFilledInputs(inputs: ExpandInput["inputs"]): null {
    if (inputs !== null) {
      throw new FlowNotFoundException(
        "the flow these inputs fill cannot be launched in this repository",
      );
    }
    return null;
  }
}
