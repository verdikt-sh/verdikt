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
import { FlowVariantStepService } from "@repo/core/modules/flow/services/flow-variant-step/flow-variant-step.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionTokensReachedEvent } from "@repo/core/modules/session/domain/session/session-tokens-reached.event";
import { SessionService } from "@repo/core/modules/session/session.service";

type Heard = FlowStepStartedEvent | SessionTokensReachedEvent;

const MINUTE = 60_000;

@EventsHandler(FlowStepStartedEvent, SessionTokensReachedEvent)
@Injectable()
export class FlowBudgetService
  implements IEventHandler<Heard>, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger: LoggerPort;
  private readonly timers = new Map<string, ClockTimer>();

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly overrides: ItemOverrideDomainService,
    private readonly variantSteps: FlowVariantStepService,
    private readonly queue: FlowRunQueueService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      for (const run of await this.runs.unfinished()) {
        await this.armed(run, run.currentStep()?.seq ?? 0);
      }
    } catch (error) {
      this.logger.error("the budgets of the running variants stay unwatched", {
        err: error,
      });
    }
  }

  public onModuleDestroy(): void {
    for (const timer of this.timers.values()) {
      timer.cancel();
    }
    this.timers.clear();
  }

  public async handle(event: Heard): Promise<void> {
    try {
      await (event instanceof FlowStepStartedEvent
        ? this.started(event.props)
        : this.tokensReached(event.props.sessionId));
    } catch (error) {
      this.logger.error("a variant goes on past its budget", { err: error });
    }
  }

  private async started({
    runId,
    seq,
  }: FlowStepStartedEvent["props"]): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run !== null) {
      await this.armed(run, seq);
    }
  }

  private async tokensReached(sessionId: string): Promise<void> {
    const run = await this.runs.bySessionId(sessionId);
    const seq = run?.runs().stepOf(sessionId)?.seq ?? null;
    if (run !== null && seq !== null) {
      await this.reached(run.id, seq);
    }
  }

  private async armed(run: FlowRunAggregate, seq: number): Promise<void> {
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
      this.timed(run.id, {
        seq,
        at: new Date(step.startedAt.getTime() + budget.minutes * MINUTE),
      });
    }
    if (budget.tokens !== null && step.sessionId !== null) {
      this.sessions.limitTokens(step.sessionId, budget.tokens);
    }
  }

  private timed(runId: string, { seq, at }: { seq: number; at: Date }): void {
    const key = `${runId}/${String(seq)}`;
    this.timers.get(key)?.cancel();
    this.timers.set(
      key,
      this.clock.timer(at, () => {
        this.timers.delete(key);
        this.reached(runId, seq).catch((error: unknown) => {
          this.logger.error("a variant goes on past its budget", {
            runId,
            seq,
            err: error,
          });
        });
      }),
    );
  }

  private reached(runId: string, seq: number): Promise<void> {
    return this.queue.queued(runId, () =>
      this.variantSteps.budgetReached({ runId, seq }),
    );
  }
}
