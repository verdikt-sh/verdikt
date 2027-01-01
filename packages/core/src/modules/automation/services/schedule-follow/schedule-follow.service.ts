import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { PlacedSlots } from "@repo/core/libs/async/placed-slots";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { LateReason } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import {
  type LaunchLine,
  OccurrenceLaunchService,
} from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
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

export const FETCHES_AT_ONCE = 4;

export const FETCH_AGAIN_AFTER_MS = 5000;

export const LETS_PASS_MS = 250;

interface Watch {
  since: Date;
  lookedAt: Date;
  wakesAt: Date;
}

interface LookLine extends LaunchLine {
  fetchedOnce: (fetch: () => Promise<boolean>) => Promise<boolean>;
}

interface StartInTurn {
  automation: AutomationAggregate;
  start: (line: LookLine) => Promise<void>;
}

interface PlaceInLook {
  turns: PlacedSlots;
  place: number;
}

@Injectable()
export class ScheduleFollowService implements OnModuleDestroy {
  readonly #looks = new CoalescedRun(() => this.lookOnce());
  readonly #logger: LoggerPort;
  #state: "waiting" | "following" | "stopped" = "waiting";
  #timer: ClockTimer | null = null;
  #watch: Watch | null = null;
  #woke = false;
  readonly #fetches = new Map<string, PlacedSlots>();
  #places = 0;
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
          const [then = next] = this.schedule.next(automation.cron, {
            after: at,
            count: 1,
          });
          next = then < next ? then : next;
        } catch (error) {
          this.notFollowed(automation, error);
        }
      }
      this.startInTurn(starts);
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
    if (due.kind === "reserved") {
      return {
        automation,
        start: (line) => this.launches.launch(due.occurrence, line),
      };
    }
    if (due.kind !== "paused") {
      return null;
    }
    this.#rechecking.add(automation.id);
    return {
      automation,
      start: (line) =>
        this.startAfterPause(automation, {
          due: { scheduledFor: due.scheduledFor, look },
          line,
        }),
    };
  }

  private startInTurn(starts: readonly StartInTurn[]): void {
    const turns = this.slots(1);
    for (const { automation, start } of starts) {
      const place = this.#places;
      this.#places += 1;
      const before = this.#lastStarts.get(automation.id) ?? Promise.resolve();
      const line = this.lineOf(automation, { turns, place });
      const queues = [turns, this.fetchesOf(automation)];
      for (const queue of queues) {
        queue.expect(place);
      }
      this.#lastStarts.set(
        automation.id,
        before
          .then(() => (this.isFollowing() ? start(line) : undefined))
          .finally(() => {
            for (const queue of queues) {
              queue.expectNoMore(place);
            }
          }),
      );
    }
  }

  private lineOf(
    automation: AutomationAggregate,
    { turns, place }: PlaceInLook,
  ): LookLine {
    const fetchedOnce = (fetch: () => Promise<boolean>): Promise<boolean> =>
      this.fetchesOf(automation).run(place, () =>
        this.isFollowing() ? fetch() : Promise.resolve(false),
      );
    return {
      fetchedOnce,
      fetched: async (fetch) => {
        if (!(await fetchedOnce(fetch)) && this.isFollowing()) {
          await this.passed(FETCH_AGAIN_AFTER_MS);
          await fetchedOnce(fetch);
        }
      },
      inTurn: (work) =>
        turns.run(place, () =>
          this.isFollowing() ? work() : Promise.resolve(null),
        ),
    };
  }

  private fetchesOf({ repo }: AutomationAggregate): PlacedSlots {
    const [server = ""] = repo.remote?.split("/", 1) ?? [];
    const fetches = this.#fetches.get(server) ?? this.slots(FETCHES_AT_ONCE);
    this.#fetches.set(server, fetches);
    return fetches;
  }

  private slots(size: number): PlacedSlots {
    return new PlacedSlots(size, () => this.passed(LETS_PASS_MS));
  }

  private passed(ms: number): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.clock.timer(new Date(this.clock.now().getTime() + ms), resolve);
    return promise;
  }

  private async startAfterPause(
    automation: AutomationAggregate,
    { due, line }: { due: PausedDue; line: LookLine },
  ): Promise<void> {
    let occurrence: OccurrenceAggregate | null = null;
    try {
      const checked = await line.fetchedOnce(async () => {
        await this.rechecks.recheckDue(automation.id);
        return true;
      });
      if (!checked) {
        return;
      }
      occurrence = await this.dues.takeAfterPause(automation, due);
      this.#rechecking.delete(automation.id);
      void this.look();
    } catch (error) {
      this.#rechecking.delete(automation.id);
      this.notFollowed(automation, error);
    }
    if (occurrence !== null) {
      await this.launches.launch(occurrence, line);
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
