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
import type {
  Flow,
  FlowChoices,
  FlowLaunch,
  FlowLevel,
  FrozenScript,
  RunStatus,
  StepTarget,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import {
  FlowCatalogService,
  flowIdOf,
  type WatchCatalogOptions,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import {
  type FlowRunChange,
  FlowRunNoticeService,
  type WatchRunsOptions,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import {
  FlowScriptStepService,
  type ScriptStepEndInput,
} from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import {
  FlowStartCheckService,
  type StartCheck,
  type StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import {
  type EnterOutputInput,
  FlowStepOutputService,
} from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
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
  FlowLevel,
  FrozenScript,
  InputValue,
  RunStatus,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
export type {
  FlowRunChange,
  WatchRunsOptions,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
export type { OutputsByStep } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
export type { EnterOutputInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
export type {
  SuggesterInput,
  SuggesterTrustInput,
} from "@repo/core/modules/flow/services/flow-suggest/flow-suggest.service";
export type { ScriptStepEndInput } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
export type {
  StartCheck,
  StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";

export interface FlowRunSkillStepView {
  kind: "skill";
  skill: string;
  args: string | null;
  prompt: string;
  transition: Transition;
}

export interface FlowRunScriptStepView {
  kind: "script";
  id: string;
  path: string;
  transition: "goes-on";
  outputs: Record<string, string>;
}

export type FlowRunStepView = FlowRunSkillStepView | FlowRunScriptStepView;

export interface FlowRunView {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: FlowRunStepView[];
  stepIndex: number;
  missing: string[];
  done: boolean;
  next: StepTarget | null;
}

export interface FlowRunStepRead {
  run: FlowRunView;
  seq: number;
  taskId: string;
}

export interface RunStepInput {
  runId: string;
  seq: number;
}

export interface FlowStepOf {
  flow: string;
  level: FlowLevel;
  run: string;
  step: number;
  steps: number;
  skill: string;
}

export interface ExpandInput {
  repoId: string;
  prompt: string;
  choices: FlowChoices;
}

export interface TrustFlowInput extends ExpandInput {
  questions: readonly StartQuestion[];
}

export interface FlowStart {
  session: SessionView | null;
  flowStep: StepTarget | null;
}

export interface NextStepInput {
  sessionId: string;
  fromStep: number;
}

export interface ReplyEndedInput {
  sessionId: string;
  lastAssistantMessage: string | null;
  stepIndex: number | null;
}

interface ReplyEndedNowInput {
  sessionId: string;
  emittedFor: number;
  marker: boolean;
}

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

  public list(repoId: string): Promise<Flow[]> {
    return this.catalog.offered(repoId);
  }

  public async expand({
    repoId,
    prompt,
    choices,
  }: ExpandInput): Promise<FlowLaunch | null> {
    if (!prompt.trimStart().startsWith("/")) {
      return null;
    }
    const { flows, origins } = await this.catalog.launchable(repoId);
    const flow = this.expansion.chosen({ prompt, flows });
    const origin = flow === null ? null : origins.get(flowIdOf(flow.ref));
    if (flow === null || origin === undefined || origin === null) {
      return null;
    }
    const scripts = await this.scripts.frozen({ flow, origin });
    const launch = this.expansion.expanded({ prompt, flows, choices, scripts });
    return launch === null ? null : { ...launch, source: origin.source };
  }

  public async prepare(input: ExpandInput): Promise<StartCheck> {
    const launch = await this.expand(input);
    return launch === null
      ? { refused: null, missing: [], questions: [] }
      : this.startCheck.prepare(launch);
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
    const first = launch.first;
    const run = FlowRunAggregate.start({
      id: uuidV7(at),
      taskId: session.taskId,
      sessionId: first === null ? null : session.id,
      ref: launch.ref,
      source: launch.source,
      snapshot: launch.flow,
      at,
    });
    await this.runs.save(run);
    if (first === null) {
      return { session: null, flowStep: this.scriptSteps.startedHead(run, at) };
    }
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
    this.notice.stepStarted(run, { step: 0, at });
    return { session: created, flowStep: null };
  }

  public async run(sessionId: string): Promise<FlowRunView | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null
      ? null
      : this.viewOf(run, run.stepOf(sessionId)?.seq ?? 0);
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
    return { run: this.viewOf(run, seq), seq, taskId: run.taskId };
  }

  public enterOutput(input: EnterOutputInput): Promise<boolean> {
    return this.stepOutputs.entered(input);
  }

  public rerunStep(input: RunStepInput): Promise<StepTarget | null> {
    return this.stepOutputs.rerun(input);
  }

  public suggester(input: SuggesterInput): Promise<FrozenScript | null> {
    return this.suggesters.suggester(input);
  }

  public trustSuggester(input: SuggesterTrustInput): Promise<boolean> {
    return this.suggesters.trust(input);
  }

  public scriptStepEnded(input: ScriptStepEndInput): Promise<void> {
    return this.queued(input.runId, () => this.scriptSteps.ended(input));
  }

  public async stepOf(
    sessionId: string,
    stepIndex: number,
  ): Promise<FlowStepOf | null> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.snapshotStep(stepIndex) ?? null;
    return run === null || step === null
      ? null
      : {
          flow: run.snapshot.name,
          level: run.ref.level,
          run: run.id,
          step: stepIndex,
          steps: run.snapshot.steps.length,
          skill: step.kind === "skill" ? step.skill : `./${step.script.path}`,
        };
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
    return this.queued(found.id, () => this.nextNow({ sessionId, fromStep }));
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
      this.replyEndedNow({ sessionId, emittedFor: stepIndex, marker }),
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
        run?.stepOf(sessionId)?.seq !== stepIndex ||
        !run.workStarted({ seq: stepIndex, at: this.clock.now() })
      ) {
        return false;
      }
      await this.runs.save(run);
      this.notice.changed(sessionId);
      return true;
    });
  }

  private async nextNow({
    sessionId,
    fromStep,
  }: NextStepInput): Promise<FlowRunView> {
    const run = await this.runs.bySessionId(sessionId);
    if (run === null) {
      throw new ArgumentInvalidException("this session runs no flow", {
        metadata: { sessionId },
      });
    }
    if (run.stepOf(sessionId)?.seq === fromStep) {
      await this.scriptSteps.handedOver({
        run,
        from: sessionId,
        seq: fromStep,
      });
    }
    return this.viewOf(run, run.stepOf(sessionId)?.seq ?? 0);
  }

  private async replyEndedNow({
    sessionId,
    emittedFor,
    marker,
  }: ReplyEndedNowInput): Promise<boolean> {
    const run = await this.runs.bySessionId(sessionId);
    if (run?.stepOf(sessionId)?.seq !== emittedFor) {
      return false;
    }
    const goesOn = run.snapshotStep(emittedFor)?.transition === "goes-on";
    if (
      marker &&
      goesOn &&
      (await this.scriptSteps.handedOver({
        run,
        from: sessionId,
        seq: emittedFor,
      }))
    ) {
      return true;
    }
    if (run.replyEnded({ seq: emittedFor, marker, at: this.clock.now() })) {
      await this.runs.save(run);
      this.notice.changed(sessionId);
    }
    return false;
  }

  public watchRuns(options: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    return this.notice.watch(options);
  }

  private queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    return this.queue.queued(runId, work);
  }

  private viewOf(run: FlowRunAggregate, seq: number): FlowRunView {
    const recorded = run.outputsById();
    return {
      runId: run.id,
      status: run.status,
      flowName: run.snapshot.name,
      steps: run.snapshot.steps.map((step, index): FlowRunStepView =>
        step.kind === "skill"
          ? {
              kind: "skill",
              skill: step.skill,
              args: step.args,
              prompt: this.expansion.startOf(run.snapshot, {
                index,
                outputs: run.outputsBefore(index),
                masked: true,
              }).prompt,
              transition: step.transition,
            }
          : {
              kind: "script",
              id: step.id,
              path: step.script.path,
              transition: "goes-on",
              outputs: { ...recorded[step.id]?.outputs },
            },
      ),
      stepIndex: seq,
      missing: run.heldFor(seq),
      done: run.isOnLastStep(seq),
      next: run.targetAt(seq + 1),
    };
  }
}
