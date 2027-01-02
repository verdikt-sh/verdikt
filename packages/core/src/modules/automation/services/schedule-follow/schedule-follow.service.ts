import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { LateReason } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { OccurrenceLaunchService } from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
import {
  type DueRun,
  LATE_AFTER_MS,
  type Look,
  type PausedDue,
  ScheduleDueService,
} from "@repo/core/modules/automation/services/schedule-due/schedule-due.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export const LONGEST_WAIT_MS = 15 * 60_000;

interface Watch {
  since: Date;
  lookedAt: Date;
  wakesAt: Date;
}

interface StartInTurn {
  automationId: string;
  start: () => Promise<void>;
}

@Injectable()
export class ScheduleFollowService implements OnModuleDestroy {
  readonly #looks = new CoalescedRun(() => this.lookOnce());
  readonly #logger: LoggerPort;
  #state: "waiting" | "following" | "stopped" = "waiting";
  #timer: ClockTimer | null = null;
  #watch: Watch | null = null;
  #woke = false;
  readonly #lastStarts = new Map<string, Promise<void>>();
  readonly #rechecking = new Set<string>();
  #timeZone: string | null = null;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly dues: ScheduleDueService,
    private readonly schedule: ScheduleService,
    private readonly launches: OccurrenceLaunchService,
    private readonly rechecks: AutomationRecheckService,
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
    await this.look();
  }

  public async woke(): Promise<void> {
    if (this.isFollowing()) {
      this.#woke = true;
      await this.look();
    }
  }

  public look(): Promise<void> {
    return this.#looks.run();
  }

  public async onModuleDestroy(): Promise<void> {
    this.#state = "stopped";
    this.#timer?.cancel();
    await this.look();
  }

  private isFollowing(): boolean {
    return this.#state === "following";
  }

  private async lookOnce(): Promise<void> {
    if (!this.isFollowing()) {
      return;
    }
    const at = this.clock.now();
    const look: Look = { at, lateReasonOf: this.lateReasons(at) };
    let next = new Date(at.getTime() + LONGEST_WAIT_MS);
    try {
      const followed = await this.automations.findFollowed();
      const automations = followed.filter(
        ({ id }) => !this.#rechecking.has(id),
      );
      this.tellsNewTimeZone(automations);
      const checked: AutomationAggregate[] = [];
      const starts: StartInTurn[] = [];
      for (const automation of automations) {
        try {
          const due = await this.dues.take(automation, look);
          if (due.kind === "nothing") {
            checked.push(automation);
          }
          const start = this.startOf(automation, { due, look });
          if (start !== null) {
            starts.push(start);
          }
          const { cron } = automation;
          const [then = next] =
            cron === null
              ? []
              : this.schedule.next(cron, { after: at, count: 1 });
          next = then < next ? then : next;
        } catch (error) {
          this.notFollowed(automation, error);
        }
      }
      void this.startInTurn(starts);
      await this.automations.saveCheckedUntil(checked, at);
    } catch (error) {
      this.#logger.error("the schedules of automations were not followed", {
        err: error,
      });
    }
    this.waitUntil(next, at);
  }

  private startOf(
    automation: AutomationAggregate,
    { due, look }: { due: DueRun; look: Look },
  ): StartInTurn | null {
    const { id: automationId } = automation;
    if (due.kind === "reserved") {
      return {
        automationId,
        start: () => this.launches.launch(due.occurrence),
      };
    }
    if (due.kind !== "paused") {
      return null;
    }
    this.#rechecking.add(automationId);
    return {
      automationId,
      start: () =>
        this.startAfterPause(automation, {
          scheduledFor: due.scheduledFor,
          look,
        }),
    };
  }

  private async startInTurn(starts: readonly StartInTurn[]): Promise<void> {
    const turns = starts.map(({ automationId, start }) => {
      const before = this.#lastStarts.get(automationId) ?? Promise.resolve();
      const { promise, resolve } = Promise.withResolvers<void>();
      this.#lastStarts.set(automationId, promise);
      return { start, before, done: resolve };
    });
    for (const { start, before, done } of turns) {
      await before;
      if (this.isFollowing()) {
        await start();
      }
      done();
    }
  }

  private async startAfterPause(
    automation: AutomationAggregate,
    due: PausedDue,
  ): Promise<void> {
    let occurrence: OccurrenceAggregate | null = null;
    try {
      await this.rechecks.recheckDue(automation.id);
      occurrence = await this.dues.takeAfterPause(automation, due);
      this.#rechecking.delete(automation.id);
      void this.look();
    } catch (error) {
      this.#rechecking.delete(automation.id);
      this.notFollowed(automation, error);
    }
    if (occurrence !== null) {
      await this.launches.launch(occurrence);
    }
  }

  private notFollowed({ id }: AutomationAggregate, error: unknown): void {
    this.#logger.error("the schedule of an automation was not followed", {
      err: error,
      automationId: id,
    });
  }

  private lateReasons(at: Date): Look["lateReasonOf"] {
    const watch = this.#watch;
    const since = watch === null || at < watch.since ? at : watch.since;
    const asleep =
      this.#woke ||
      (watch !== null &&
        at.getTime() - watch.wakesAt.getTime() > LATE_AFTER_MS);
    this.#woke = false;
    this.#watch = { since, lookedAt: at, wakesAt: at };
    return (scheduled): LateReason | null => {
      if (scheduled <= since) {
        return "closed";
      }
      return asleep && watch !== null && scheduled > watch.lookedAt
        ? "asleep"
        : null;
    };
  }

  private tellsNewTimeZone(automations: readonly AutomationAggregate[]): void {
    const timeZone = this.clock.timeZone();
    if (this.#timeZone !== null && this.#timeZone !== timeZone) {
      for (const { id } of automations) {
        this.notice.changed(id);
      }
    }
    this.#timeZone = timeZone;
  }

  private waitUntil(next: Date, lookedAt: Date): void {
    this.#timer?.cancel();
    if (!this.isFollowing() || this.#watch === null) {
      return;
    }
    this.#watch = { ...this.#watch, lookedAt, wakesAt: next };
    this.#timer = this.clock.timer(next, () => {
      void this.look();
    });
  }
}
