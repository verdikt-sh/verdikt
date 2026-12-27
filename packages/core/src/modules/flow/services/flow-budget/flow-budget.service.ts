import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowVariantStepService } from "@repo/core/modules/flow/services/flow-variant-step/flow-variant-step.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionTokensReachedEvent } from "@repo/core/modules/session/domain/session/session-tokens-reached.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";

type Heard =
  | FlowStepStartedEvent
  | SessionTokensReachedEvent
  | ToolQuestionOpenedEvent
  | ToolQuestionClosedEvent;

interface StepPlace {
  runId: string;
  seq: number;
}

interface Deadline {
  at: Date;
  timer: ClockTimer | null;
}

interface Pause {
  step: StepPlace;
  since: Date;
  questionIds: Set<string>;
}

const MINUTE = 60_000;

const BUDGET_UNWATCHED = "The budget of this step could not be watched.";

const BUDGET_NOT_APPLIED =
  "This step reached its budget, which could not be applied.";

function keyOf({ runId, seq }: StepPlace): string {
  return `${runId}/${String(seq)}`;
}

@EventsHandler(
  FlowStepStartedEvent,
  SessionTokensReachedEvent,
  ToolQuestionOpenedEvent,
  ToolQuestionClosedEvent,
)
@Injectable()
export class FlowBudgetService
  implements IEventHandler<Heard>, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger: LoggerPort;
  private readonly deadlines = new Map<string, Deadline>();
  private readonly pauses = new Map<string, Pause>();
  private readonly openQuestions = new Set<string>();

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly overrides: ItemOverrideDomainService,
    private readonly variantSteps: FlowVariantStepService,
    private readonly queue: FlowRunQueueService,
    private readonly sessions: SessionService,
    private readonly failures: FlowStepFailureService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    const from = this.clock.now();
    try {
      for (const run of await this.runs.unfinished()) {
        for (const seq of run.liveSeqs()) {
          await this.armed(run, { seq, from });
        }
      }
    } catch (error) {
      this.logger.error("the budgets of the running variants stay unwatched", {
        err: error,
      });
    }
  }

  public onModuleDestroy(): void {
    for (const { timer } of this.deadlines.values()) {
      timer?.cancel();
    }
    this.deadlines.clear();
  }

  public async handle(event: Heard): Promise<void> {
    if (event instanceof ToolQuestionOpenedEvent) {
      await this.questionOpened(event.props);
      return;
    }
    if (event instanceof ToolQuestionClosedEvent) {
      this.questionClosed(event.props);
      return;
    }
    try {
      await (event instanceof FlowStepStartedEvent
        ? this.started(event.props)
        : this.tokensReached(event.props.sessionId));
    } catch (error) {
      await (event instanceof FlowStepStartedEvent
        ? this.failures.stopped({
            runId: event.props.runId,
            seq: event.props.seq,
            reason: BUDGET_UNWATCHED,
            err: error,
          })
        : this.failures.failedIn({
            sessionId: event.props.sessionId,
            reason: BUDGET_NOT_APPLIED,
            err: error,
          }));
    }
  }

  private async started({
    runId,
    seq,
    at,
  }: FlowStepStartedEvent["props"]): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run !== null) {
      await this.armed(run, { seq, from: at });
    }
  }

  private async tokensReached(sessionId: string): Promise<void> {
    const run = await this.runs.bySessionId(sessionId);
    const seq = run?.runs().stepOf(sessionId)?.seq ?? null;
    if (run !== null && seq !== null) {
      await this.applied(run.id, seq);
    }
  }

  private async armed(
    run: FlowRunAggregate,
    { seq, from }: { seq: number; from: Date },
  ): Promise<void> {
    const step = run.stepAt(seq);
    const snapshot = run.path().snapshotStep(seq);
    if (
      step === null ||
      snapshot === null ||
      step.item === null ||
      !step.isIn("running")
    ) {
      return;
    }
    const budget = this.overrides.budgetOf(snapshot, step.item.value);
    if (budget === null) {
      return;
    }
    if (budget.minutes !== null) {
      this.timed(
        { runId: run.id, seq },
        new Date(from.getTime() + budget.minutes * MINUTE),
      );
    }
    if (budget.tokens !== null && step.sessionId !== null) {
      this.sessions.limitTokens(step.sessionId, budget.tokens);
    }
  }

  private async questionOpened({
    questionId,
    caller,
  }: ToolQuestionOpenedEvent["props"]): Promise<void> {
    if (caller.kind !== "flow") {
      return;
    }
    const since = this.clock.now();
    this.openQuestions.add(questionId);
    this.paused(
      { runId: caller.runId, seq: caller.stepSeq },
      { questionId, since },
    );
    try {
      for (const step of await this.stepsAbove(caller.runId)) {
        if (this.openQuestions.has(questionId)) {
          this.paused(step, { questionId, since });
        }
      }
    } catch (error) {
      this.logger.error(
        "the budget of a variant whose sub-flow asks could not be paused",
        { runId: caller.runId, err: error },
      );
    }
  }

  private async stepsAbove(runId: string): Promise<StepPlace[]> {
    const parent = (await this.runs.getById(runId))?.parent() ?? null;
    return parent === null
      ? []
      : [parent, ...(await this.stepsAbove(parent.runId))];
  }

  private paused(
    step: StepPlace,
    { questionId, since }: { questionId: string; since: Date },
  ): void {
    const key = keyOf(step);
    const pause = this.pauses.get(key) ?? null;
    if (pause !== null) {
      pause.questionIds.add(questionId);
      return;
    }
    this.pauses.set(key, { step, since, questionIds: new Set([questionId]) });
    const deadline = this.deadlines.get(key) ?? null;
    if (deadline !== null) {
      deadline.timer?.cancel();
      deadline.timer = null;
    }
  }

  private questionClosed({
    questionId,
  }: ToolQuestionClosedEvent["props"]): void {
    this.openQuestions.delete(questionId);
    for (const [key, { step, since, questionIds }] of this.pauses) {
      if (questionIds.delete(questionId) && questionIds.size === 0) {
        this.pauses.delete(key);
        const deadline = this.deadlines.get(key) ?? null;
        if (deadline !== null) {
          const waited = this.clock.now().getTime() - since.getTime();
          this.timed(step, new Date(deadline.at.getTime() + waited));
        }
      }
    }
  }

  private timed(step: StepPlace, at: Date): void {
    const key = keyOf(step);
    this.deadlines.get(key)?.timer?.cancel();
    this.deadlines.set(key, {
      at,
      timer: this.pauses.has(key)
        ? null
        : this.clock.timer(at, () => {
            this.deadlines.delete(key);
            void this.applied(step.runId, step.seq);
          }),
    });
  }

  private async applied(runId: string, seq: number): Promise<void> {
    try {
      await this.reached(runId, seq);
    } catch (error) {
      await this.failures.stopped({
        runId,
        seq,
        reason: BUDGET_NOT_APPLIED,
        err: error,
      });
    }
  }

  private reached(runId: string, seq: number): Promise<void> {
    return this.queue.queued(runId, () =>
      this.variantSteps.budgetReached({ runId, seq }),
    );
  }
}
