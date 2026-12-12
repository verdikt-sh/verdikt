import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import {
  FlowRunAggregate,
  type HandOverInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  Flow,
  FlowChoices,
  FlowLaunch,
  FlowLevel,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import {
  FlowCatalogService,
  type WatchCatalogOptions,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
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
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunStepView {
  skill: string;
  args: string | null;
  prompt: string;
  transition: Transition;
}

export interface FlowRunView {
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
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      for (const run of await this.runs.findAll()) {
        await this.repaired(run);
      }
    } catch (error) {
      this.logger.error(
        "the steps handed over to no session stay handed over",
        {
          err: error,
        },
      );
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
    return this.expansion.expanded({
      prompt,
      flows: await this.list(repoId),
      choices,
    });
  }

  public async createSession(
    session: NewSession,
    launch: FlowLaunch,
  ): Promise<SessionView> {
    if ((await this.runs.getById(session.id)) !== null) {
      throw new ArgumentInvalidException("a flow run already has this id", {
        metadata: { sessionId: session.id },
      });
    }
    const run = FlowRunAggregate.start({
      sessionId: session.id,
      ref: launch.ref,
      snapshot: launch.flow,
      at: this.clock.now(),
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
    return created;
  }

  public async run(sessionId: string): Promise<FlowRunView | null> {
    const run = await this.runs.getById(sessionId);
    return run === null ? null : this.viewOf(run);
  }

  public async stepOf(
    sessionId: string,
    stepIndex: number,
  ): Promise<FlowStepOf | null> {
    const run = await this.runs.getById(sessionId);
    const step = run?.snapshot.steps[stepIndex] ?? null;
    return run === null || step === null
      ? null
      : {
          flow: run.snapshot.name,
          level: run.ref.level,
          run: run.sessionId,
          step: stepIndex,
          steps: run.snapshot.steps.length,
          skill: step.skill,
        };
  }

  public next({ sessionId, fromStep }: NextStepInput): Promise<FlowRunView> {
    return this.queued(sessionId, () => this.nextNow({ sessionId, fromStep }));
  }

  public async replyEnded({
    sessionId,
    lastAssistantMessage,
    stepIndex,
  }: ReplyEndedInput): Promise<boolean> {
    if (
      stepIndex === null ||
      !new StepDoneMarkerVO({ message: lastAssistantMessage }).isSignalled()
    ) {
      return false;
    }
    return this.queued(sessionId, () =>
      this.signalledNow(sessionId, stepIndex),
    );
  }

  private async nextNow({
    sessionId,
    fromStep,
  }: NextStepInput): Promise<FlowRunView> {
    const run = await this.runs.getById(sessionId);
    if (run === null) {
      throw new ArgumentInvalidException("this session runs no flow", {
        metadata: { sessionId },
      });
    }
    const next = run.advance(fromStep, this.handOver());
    if (next !== null) {
      await this.started(run, next);
    }
    return this.viewOf(run);
  }

  private async signalledNow(
    sessionId: string,
    emittedFor: number,
  ): Promise<boolean> {
    const run = await this.runs.getById(sessionId);
    const next = run?.signalDone(emittedFor, this.handOver()) ?? null;
    if (run === null || next === null) {
      return false;
    }
    await this.started(run, next);
    return true;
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

  private queued<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
    const done = (this.queues.get(sessionId) ?? Promise.resolve()).then(
      work,
      work,
    );
    const settled = done.catch(() => null);
    this.queues.set(sessionId, settled);
    void settled.then(() => {
      if (this.queues.get(sessionId) === settled) {
        this.queues.delete(sessionId);
      }
    });
    return done;
  }

  private handOver(): HandOverInput {
    return { sessionId: randomUUID(), at: this.clock.now() };
  }

  private async started(
    run: FlowRunAggregate,
    next: FlowRunAggregate,
  ): Promise<void> {
    await this.runs.save([run, next]);
    try {
      await this.sessions.startStep(run.sessionId, {
        sessionId: next.sessionId,
        step: this.expansion.stepStart(next.snapshot, next.stepIndex),
      });
    } catch (error) {
      await this.takenBack(run, next.sessionId).catch((removal: unknown) => {
        this.logger.error(
          "the run of a step session not created stays recorded",
          {
            sessionId: next.sessionId,
            err: removal,
          },
        );
      });
      throw error;
    }
    this.changed(run.sessionId);
    this.changed(next.sessionId);
  }

  private async repaired(run: FlowRunAggregate): Promise<void> {
    const nextId = run.nextSessionId;
    if (nextId !== null && (await this.sessions.titleOf(nextId)) === null) {
      await this.takenBack(run, nextId);
    }
  }

  private async takenBack(
    run: FlowRunAggregate,
    nextSessionId: string,
  ): Promise<void> {
    const next = await this.runs.getById(nextSessionId);
    if (next !== null) {
      await this.runs.delete(next);
    }
    if (run.takeBack(nextSessionId, this.clock.now())) {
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

  private viewOf(run: FlowRunAggregate): FlowRunView {
    return {
      flowName: run.snapshot.name,
      steps: run.snapshot.steps.map(({ skill, args, transition }, index) => ({
        skill,
        args,
        prompt: this.expansion.stepStart(run.snapshot, index).prompt,
        transition,
      })),
      stepIndex: run.stepIndex,
      done: run.isDone(),
      nextSessionId: run.nextSessionId,
    };
  }
}
