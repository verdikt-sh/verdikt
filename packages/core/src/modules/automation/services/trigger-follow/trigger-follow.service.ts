import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import {
  type KeptAnswer,
  type LookedAutomation,
  TriggerLookService,
} from "@repo/core/modules/automation/services/trigger-look/trigger-look.service";
import { TriggerQueueService } from "@repo/core/modules/automation/services/trigger-queue/trigger-queue.service";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const AFTER_AN_ERROR_MS = 60_000;

@Injectable()
export class TriggerFollowService implements OnModuleDestroy {
  readonly #passes = new CoalescedRun(() => this.pass());
  readonly #logger: LoggerPort;
  readonly #looks = new Map<string, Promise<void>>();
  readonly #writes = new Set<Promise<void>>();
  readonly #notBefore = new Map<string, Date>();
  #asked = new Set<string>();
  #asksAll = false;
  #state: "waiting" | "following" | "stopped" = "waiting";
  #timer: ClockTimer | null = null;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(TRIGGER_READING_REPOSITORY)
    private readonly readings: TriggerReadingRepositoryPort,
    private readonly looks: TriggerLookService,
    private readonly queue: TriggerQueueService,
    private readonly rechecks: AutomationRecheckService,
    private readonly turns: AutomationTurnService,
    private readonly notice: AutomationNoticeService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.#logger = logging.child({ context: "automation" });
  }

  public async start(): Promise<void> {
    if (this.#state === "waiting") {
      this.#state = "following";
    }
    await this.woke();
  }

  public woke(): Promise<void> {
    this.#asksAll = true;
    return this.follow();
  }

  public follow(): Promise<void> {
    return this.#passes.run();
  }

  public async lookNow(id: string): Promise<void> {
    this.#asked.add(id);
    await this.follow();
    for (
      let look = this.#looks.get(id);
      look !== undefined;
      look = this.#looks.get(id)
    ) {
      await look;
    }
  }

  public async resume(id: string): Promise<void> {
    await this.turns.live(id);
    const reading = await this.readings.getById(id);
    if (reading?.resume(this.clock.now()) === true) {
      await this.readings.save(reading);
      this.notice.changed(id);
    }
    void this.lookNow(id);
  }

  public async onModuleDestroy(): Promise<void> {
    this.#state = "stopped";
    this.#timer?.cancel();
    await this.follow();
    await Promise.all(this.#writes);
  }

  private isFollowing(): boolean {
    return this.#state === "following";
  }

  private async pass(): Promise<void> {
    if (!this.isFollowing()) {
      return;
    }
    const asked = this.#asked;
    const asksAll = this.#asksAll;
    this.#asked = new Set();
    this.#asksAll = false;
    const at = this.clock.now();
    const waits: Date[] = [];
    try {
      const automations = await this.automations.findTriggered();
      const readings = new Map(
        (await this.readings.findOf(automations.map(({ id }) => id))).map(
          (reading) => [reading.id, reading],
        ),
      );
      if (!this.isFollowing()) {
        return;
      }
      for (const automation of automations) {
        const { id, followedTrigger: starts } = automation;
        const isAsked = asksAll || asked.has(id);
        if (this.#looks.has(id)) {
          if (isAsked) {
            this.#asked.add(id);
          }
          continue;
        }
        const reading =
          readings.get(id) ?? TriggerReadingAggregate.begin(id, at);
        if (starts === null || reading.stop !== null) {
          continue;
        }
        const next = this.nextOf(reading, at);
        if (isAsked) {
          reading.triesAfresh();
        } else if (next > at) {
          waits.push(next);
          continue;
        }
        this.startLook({ automation, starts, reading, at });
      }
    } catch (error) {
      this.#logger.error("the triggers of automations were not followed", {
        err: error,
      });
      waits.push(this.afterAnError());
    }
    this.waitUntil(waits);
  }

  private nextOf(reading: TriggerReadingAggregate, at: Date): Date {
    const notBefore = this.#notBefore.get(reading.id) ?? null;
    if (notBefore !== null && notBefore > at) {
      return notBefore;
    }
    return reading.isDue(at) ? at : (reading.nextLookAt ?? at);
  }

  private startLook(looked: LookedAutomation): void {
    const { id } = looked.automation;
    this.#notBefore.delete(id);
    this.#looks.set(
      id,
      this.look(looked).then(() => {
        this.#looks.delete(id);
        return this.follow();
      }),
    );
  }

  private async look(looked: LookedAutomation): Promise<void> {
    const { id } = looked.automation;
    try {
      const answer = await this.looks.ask(looked);
      if (answer.kind === "cut-short" || !this.isFollowing()) {
        this.#notBefore.set(id, this.afterAnError());
        return;
      }
      const writing = this.keep(looked, answer);
      this.#writes.add(writing);
      await writing.finally(() => this.#writes.delete(writing));
    } catch (error) {
      this.#notBefore.set(id, this.afterAnError());
      this.#logger.error("the trigger of an automation was not looked at", {
        err: error,
        automationId: id,
      });
    }
  }

  private async keep(
    looked: LookedAutomation,
    answer: KeptAnswer,
  ): Promise<void> {
    const { id } = looked.automation;
    const queues = await this.looks.keep(looked, answer);
    const pause = (await this.automations.getById(id))?.pause ?? null;
    if (queues && pause !== null) {
      void this.rechecks.recheckDue(id);
    }
    void this.queue.follow(id);
  }

  private afterAnError(): Date {
    return new Date(this.clock.now().getTime() + AFTER_AN_ERROR_MS);
  }

  private waitUntil(waits: readonly Date[]): void {
    this.#timer?.cancel();
    this.#timer = null;
    const [next] = waits.toSorted((a, b) => a.getTime() - b.getTime());
    if (next === undefined || !this.isFollowing()) {
      return;
    }
    this.#timer = this.clock.timer(next, () => {
      void this.follow();
    });
  }
}
