import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { EventQueueDomainService } from "@repo/core/modules/automation/domain/services/event-queue/event-queue.domain-service";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { OccurrenceCountService } from "@repo/core/modules/automation/services/occurrence-count/occurrence-count.service";
import { OccurrenceLaunchService } from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
import { RunPlaceService } from "@repo/core/modules/automation/services/run-place/run-place.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@Injectable()
export class TriggerQueueService implements OnModuleInit, OnModuleDestroy {
  readonly #logger: LoggerPort;
  readonly #passes = new Map<string, CoalescedRun>();
  readonly #running = new Set<Promise<void>>();
  #state: "waiting" | "following" | "stopped" = "waiting";

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    @Inject(TRIGGER_READING_REPOSITORY)
    private readonly readings: TriggerReadingRepositoryPort,
    private readonly rules: EventQueueDomainService,
    private readonly places: RunPlaceService,
    private readonly counts: OccurrenceCountService,
    private readonly launches: OccurrenceLaunchService,
    private readonly turns: AutomationTurnService,
    private readonly notice: AutomationNoticeService,
    private readonly problems: AutomationProblemService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.#logger = logging.child({ context: "automation" });
  }

  public onModuleInit(): void {
    this.notice.onChanged((automationId) => {
      void this.follow(automationId);
    });
  }

  public async start(): Promise<void> {
    if (this.#state === "waiting") {
      this.#state = "following";
    }
    try {
      const queued = await this.occurrences.findQueued();
      const ids = new Set(queued.map(({ automationId }) => automationId));
      await Promise.all([...ids].map((id) => this.follow(id)));
    } catch (error) {
      this.#logger.error("the queued runs of automations were not read", {
        err: error,
      });
    }
  }

  public async follow(automationId: string): Promise<void> {
    if (!this.isFollowing()) {
      return;
    }
    const passes =
      this.#passes.get(automationId) ??
      new CoalescedRun(() => this.pass(automationId));
    this.#passes.set(automationId, passes);
    const running = passes.run();
    this.#running.add(running);
    await running;
    this.#running.delete(running);
  }

  public async onModuleDestroy(): Promise<void> {
    this.#state = "stopped";
    await Promise.all(this.#running);
  }

  private isFollowing(): boolean {
    return this.#state === "following";
  }

  private async pass(automationId: string): Promise<void> {
    try {
      if ((await this.occurrences.findNextQueued(automationId)) === null) {
        return;
      }
      const next = await this.turns.alone(automationId, () =>
        this.nextOf(automationId),
      );
      if (next !== null) {
        this.notice.changed(automationId);
        void this.launches.launch(next);
      }
    } catch (error) {
      this.#logger.error("the next run of an automation was not started", {
        err: error,
        automationId,
      });
    }
  }

  private async nextOf(
    automationId: string,
  ): Promise<OccurrenceAggregate | null> {
    const automation = await this.automations.getById(automationId);
    const trigger = automation?.followedTrigger ?? null;
    const pause = automation?.pause ?? null;
    const next = await this.occurrences.findNextQueued(automationId);
    if (
      !this.isFollowing() ||
      next === null ||
      automation === null ||
      trigger === null ||
      pause !== null ||
      (await this.places.isTaken(automationId)) ||
      (await this.isStopped(automation))
    ) {
      return null;
    }
    next.takesTurn(this.clock.now());
    await this.occurrences.save(next);
    return next;
  }

  private async isStopped(automation: AutomationAggregate): Promise<boolean> {
    const { id: automationId } = automation;
    const reading = await this.readings.getById(automationId);
    if (reading?.stop === "too-many-runs") {
      return true;
    }
    const at = this.clock.now();
    const started = await this.counts.startedOnEvents(automationId, {
      after: this.rules.countedSince(at, reading?.resumedAt ?? null),
    });
    if (!this.rules.isTooMany(started)) {
      return false;
    }
    const stopped = await this.readings.saveStop(automationId, {
      stop: "too-many-runs",
      at,
    });
    if (stopped !== null) {
      this.#logger.warn("an automation started too many runs in an hour", {
        automationId,
        started,
      });
      this.notice.changed(automationId);
      await this.problems.triggerStopped(automation, {
        stop: "too-many-runs",
        problem: null,
        asked: 0,
      });
    }
    return true;
  }
}
