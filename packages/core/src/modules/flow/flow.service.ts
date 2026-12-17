import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import type {
  Flow,
  FlowChoices,
  FlowLaunch,
  FlowLevel,
  RunStatus,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import {
  FlowCatalogService,
  flowIdOf,
  type WatchCatalogOptions,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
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
  RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunStepView {
  skill: string;
  args: string | null;
  prompt: string;
  transition: Transition;
}

export interface FlowRunView {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: FlowRunStepView[];
  stepIndex: number;
  done: boolean;
  nextSessionId: string | null;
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

export interface NextStepInput {
  sessionId: string;
  fromStep: number;
}

export interface ReplyEndedInput {
  sessionId: string;
  lastAssistantMessage: string | null;
  stepIndex: number | null;
}

interface HandOverInput {
  run: FlowRunAggregate;
  from: string;
  seq: number;
}

interface ReplyEndedNowInput {
  sessionId: string;
  emittedFor: number;
  marker: boolean;
}

export interface FlowRunChange {
  sessionId: string;
  stepStartWaiting: boolean;
}

export interface WatchRunsOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
export class FlowService implements OnApplicationBootstrap {
  private changes = 0;
  private readonly latest = new Map<string, number>();
  private wake = Promise.withResolvers<void>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly expansion: FlowExpansionDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly catalog: FlowCatalogService,
    private readonly recovery: FlowRunRecoveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    for (const runId of await this.recovery.unfinished()) {
      const changed = await this.queued(runId, () =>
        this.recovery.recovered(runId),
      );
      if (changed !== null) {
        this.changed(changed);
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
    const { flows, sources } = await this.catalog.launchable(repoId);
    const launch = this.expansion.expanded({ prompt, flows, choices });
    return launch === null
      ? null
      : { ...launch, source: sources.get(flowIdOf(launch.ref)) ?? null };
  }

  public async createSession(
    session: NewSession,
    launch: FlowLaunch,
  ): Promise<SessionView> {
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
    let created: SessionView;
    try {
      created = await this.sessions.create(
        {
          ...session,
          prompt: launch.title,
          permissionMode: launch.permissionMode,
        },
        launch.first,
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
    this.changed(session.id);
    this.stepStarted(run, { step: 0, at });
    return created;
  }

  public async run(sessionId: string): Promise<FlowRunView | null> {
    const run = await this.runs.bySessionId(sessionId);
    return run === null ? null : this.viewOf(run, sessionId);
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
          skill: step.skill,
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
      this.changed(sessionId);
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
      await this.handedOver({ run, from: sessionId, seq: fromStep });
    }
    return this.viewOf(run, sessionId);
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
      (await this.handedOver({ run, from: sessionId, seq: emittedFor }))
    ) {
      return true;
    }
    if (run.replyEnded({ seq: emittedFor, marker, at: this.clock.now() })) {
      await this.runs.save(run);
      this.changed(sessionId);
    }
    return false;
  }

  public async *watchRuns({
    signal,
  }: WatchRunsOptions): AsyncGenerator<FlowRunChange> {
    const left = leftOf(signal);
    let shown = 0;
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const woken = this.wake.promise;
      const fresh = [...this.latest]
        .filter(([, change]) => change > shown)
        .map(([sessionId]) => sessionId);
      shown = this.changes;
      for (const sessionId of fresh) {
        yield {
          sessionId,
          stepStartWaiting: await this.sessions.waitsForStepStart(sessionId),
        };
      }
      await Promise.race([woken, left]);
    }
  }

  private queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const done = (this.queues.get(runId) ?? Promise.resolve()).then(work, work);
    const settled = done.catch(() => null);
    this.queues.set(runId, settled);
    void settled.then(() => {
      if (this.queues.get(runId) === settled) {
        this.queues.delete(runId);
      }
    });
    return done;
  }

  private async handedOver({
    run,
    from,
    seq,
  }: HandOverInput): Promise<boolean> {
    const sessionId = randomUUID();
    const at = this.clock.now();
    const next = run.advance({ fromSeq: seq, nextSessionId: sessionId, at });
    if (next === null) {
      return false;
    }
    await this.runs.save(run);
    try {
      await this.sessions.startStep(from, {
        sessionId,
        step: this.expansion.stepStart(run.snapshot, next.seq),
      });
    } catch (error) {
      await this.takenBack(run, next.seq).catch((removal: unknown) => {
        this.logger.error("the step of a session not created stays recorded", {
          sessionId,
          err: removal,
        });
      });
      throw error;
    }
    this.changed(from);
    this.changed(sessionId);
    this.stepStarted(run, { step: next.seq, at });
    return true;
  }

  private async takenBack(run: FlowRunAggregate, seq: number): Promise<void> {
    if (run.takeBack(seq, this.clock.now())) {
      await this.runs.save(run);
    }
  }

  private changed(sessionId: string): void {
    this.changes += 1;
    this.latest.set(sessionId, this.changes);
    this.events.publish(new FlowRunChangedEvent(sessionId));
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }

  private stepStarted(
    run: FlowRunAggregate,
    { step, at }: { step: number; at: Date },
  ): void {
    this.events.publish(
      new FlowStepStartedEvent({
        runId: run.id,
        taskId: run.taskId,
        flow: run.snapshot.name,
        level: run.ref.level,
        step,
        steps: run.snapshot.steps.length,
        at,
      }),
    );
  }

  private viewOf(run: FlowRunAggregate, sessionId: string): FlowRunView {
    const seq = run.stepOf(sessionId)?.seq ?? 0;
    return {
      runId: run.id,
      status: run.status,
      flowName: run.snapshot.name,
      steps: run.snapshot.steps.map(({ skill, args, transition }, index) => ({
        skill,
        args,
        prompt: this.expansion.stepStart(run.snapshot, index).prompt,
        transition,
      })),
      stepIndex: seq,
      done: run.isOnLastStep(seq),
      nextSessionId: run.stepAt(seq + 1)?.sessionId ?? null,
    };
  }
}
