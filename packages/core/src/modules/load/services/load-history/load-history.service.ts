import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  LOAD_MINUTE_REPOSITORY,
  type LoadMinuteRepositoryPort,
} from "@repo/core/modules/load/database/load-minute/load-minute.repository.port";
import {
  ROLL_UP_REPOSITORY,
  type RollUpRepositoryPort,
} from "@repo/core/modules/load/database/roll-up/roll-up.repository.port";
import { LoadGroupVO } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import { LoadMinuteAggregate } from "@repo/core/modules/load/domain/load-minute/load-minute.aggregate";
import {
  DAY_MS,
  HOUR_MS,
  LoadTime,
} from "@repo/core/modules/load/domain/load.catalog";
import type {
  LoadMinuteFigures,
  MinuteSamples,
} from "@repo/core/modules/load/domain/load.types";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import { LoadRollUpDomainService } from "@repo/core/modules/load/domain/services/load-roll-up/load-roll-up.domain-service";
import {
  LOAD_RETENTION,
  LOAD_TIMINGS,
  type LoadRetention,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoadSamplerService } from "@repo/core/modules/load/services/load-sampler/load-sampler.service";
import { UnsentLoadService } from "@repo/core/modules/load/services/unsent-load/unsent-load.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@Injectable()
export class LoadHistoryService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private rolledUpHour: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private readonly written = new Map<string, LoadMinuteFigures | null>();

  public constructor(
    @Inject(LOAD_MINUTE_REPOSITORY)
    private readonly minutes: LoadMinuteRepositoryPort,
    @Inject(ROLL_UP_REPOSITORY) private readonly hours: RollUpRepositoryPort,
    private readonly sampler: LoadSamplerService,
    private readonly rollUps: LoadRollUpDomainService,
    private readonly context: LoadContextService,
    private readonly annotations: LoadAnnotationService,
    private readonly storage: DeviceStorageService,
    private readonly unsent: UnsentLoadService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
    @Inject(LOAD_TIMINGS) private readonly timings: LoadTimings,
    @Inject(LOAD_RETENTION) private readonly retention: LoadRetention,
  ) {}

  public onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      if (this.flushing !== null) {
        return;
      }
      this.flushing = this.flush()
        .catch((error: unknown) => {
          this.warnUnwritten(error);
        })
        .finally(() => {
          this.flushing = null;
        });
    }, this.timings.flushMs);
    this.timer.unref();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.sampler.stop();
    await this.flushing;
    try {
      await this.writeMinutes();
    } catch (error) {
      this.warnUnwritten(error);
    }
  }

  public async flush(): Promise<void> {
    await this.annotations.atFlush(await this.context.refresh());
    await this.sampler.settled();
    const now = this.clock.now();
    await this.writeMinutes(LoadTime.minuteOf(now));
    const hour = LoadTime.hourOf(now);
    if (this.rolledUpHour !== hour.getTime()) {
      await this.rollUp(hour);
      await this.trim(now);
      this.rolledUpHour = hour.getTime();
    }
  }

  private warnUnwritten(error: unknown): void {
    this.logger.warn("the load history could not be written", { err: error });
  }

  private async writeMinutes(before?: string): Promise<void> {
    const drained = this.sampler.drain(before);
    const forgotten = new Map(
      [...drained].filter(
        ([minute]) => before === undefined || minute < before,
      ),
    );
    try {
      await this.write(drained);
    } catch (error) {
      this.sampler.restore(forgotten);
      throw error;
    }
    for (const key of this.written.keys()) {
      if (forgotten.has(key.slice(0, key.indexOf("/")))) {
        this.written.delete(key);
      }
    }
  }

  private async write(minutes: Map<string, MinuteSamples>): Promise<void> {
    const parts = [...minutes].flatMap(([minute, groups]) =>
      [...groups.values()].map(({ group, samples }) => ({
        minute: new Date(minute),
        group,
        figures: this.rollUps.minuteOf(samples),
      })),
    );
    if (parts.length === 0) {
      return;
    }
    await this.readWritten(parts);
    await this.minutes.save(
      parts.map(({ minute, group, figures }) => {
        const before =
          this.written.get(LoadMinuteAggregate.idOf(minute, group)) ?? null;
        return LoadMinuteAggregate.record({
          minute,
          group,
          figures:
            before === null ? figures : this.rollUps.merge(before, figures),
        });
      }),
    );
  }

  private async readWritten(
    parts: readonly { minute: Date; group: LoadMinuteAggregate["group"] }[],
  ): Promise<void> {
    const unknown = parts
      .map(({ minute, group }) => LoadMinuteAggregate.idOf(minute, group))
      .filter((id) => !this.written.has(id));
    if (unknown.length === 0) {
      return;
    }
    const minutes = [
      ...new Set(
        parts
          .filter(({ minute, group }) =>
            unknown.includes(LoadMinuteAggregate.idOf(minute, group)),
          )
          .map(({ minute }) => minute.getTime()),
      ),
    ].map((time) => new Date(time));
    const found = new Map(
      (await this.minutes.findInMinutes(minutes)).map((minute) => [
        minute.id,
        minute.figures,
      ]),
    );
    for (const id of unknown) {
      this.written.set(id, found.get(id) ?? null);
    }
  }

  private async rollUp(currentHour: Date): Promise<void> {
    const latest = await this.hours.findLatestBefore(currentHour);
    const from =
      latest === null
        ? new Date(currentHour.getTime() - this.retention.minuteDays * DAY_MS)
        : new Date(latest.hour.getTime() + HOUR_MS);
    const byHour = new Map<
      string,
      {
        hour: Date;
        group: LoadMinuteAggregate["group"];
        minutes: LoadMinuteFigures[];
      }
    >();
    for (const minute of await this.minutes.findBetween(from, currentHour)) {
      if (new LoadGroupVO(minute.group).known() === null) {
        continue;
      }
      const hour = LoadTime.hourOf(minute.minute);
      const id = RollUpAggregate.idOf(hour, minute.group);
      const known = byHour.get(id) ?? {
        hour,
        group: minute.group,
        minutes: [],
      };
      known.minutes.push(minute.figures);
      byHour.set(id, known);
    }
    await this.hours.save(
      [...byHour.values()].map(({ hour, group, minutes }) =>
        RollUpAggregate.make({
          hour,
          group,
          figures: this.rollUps.rollUp(minutes),
        }),
      ),
    );
  }

  private async trim(now: Date): Promise<void> {
    const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
    await this.minutes.deleteBefore(before(this.retention.minuteDays));
    const hourDays = await this.storage.loadDays();
    if (hourDays === null) {
      return;
    }
    const unsent = await this.unsent.oldestHour();
    const kept = Math.min(
      before(hourDays).getTime(),
      Math.max(
        unsent?.getTime() ?? now.getTime(),
        before(this.retention.unsentHourDays).getTime(),
      ),
    );
    await this.hours.deleteBefore(new Date(kept));
    await this.annotations.trim(new Date(kept));
  }
}
