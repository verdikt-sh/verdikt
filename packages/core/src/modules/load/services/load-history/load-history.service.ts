import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import {
  groupKeyOf,
  type LoadGroupKey,
  type MinuteSamples,
  type MinuteSummary,
  readGroupKey,
} from "@repo/core/modules/load/domain/load.types";
import { LoadSummaryDomainService } from "@repo/core/modules/load/domain/services/load-summary/load-summary.domain-service";
import {
  LOAD_RETENTION,
  LOAD_TIMINGS,
  type LoadRetention,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoadSamplerService } from "@repo/core/modules/load/services/load-sampler/load-sampler.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const FIGURE_KEY = ["subject", "subject_id", "part"] as const;

interface FiguresRow {
  subject: string;
  subject_id: string;
  part: string;
  cpu_median: number;
  cpu_peak: number;
  memory_median: number;
  memory_peak: number;
}

function startOf(at: Date, unitMs: number): Date {
  return new Date(Math.floor(at.getTime() / unitMs) * unitMs);
}

function figuresRow(
  group: LoadGroupKey,
  summary: MinuteSummary | Omit<MinuteSummary, "samples">,
): FiguresRow {
  return {
    subject: group.subject,
    subject_id: group.subjectId,
    part: group.part,
    cpu_median: summary.cpuMedian,
    cpu_peak: summary.cpuPeak,
    memory_median: summary.memoryMedian,
    memory_peak: summary.memoryPeak,
  };
}

@Injectable()
export class LoadHistoryService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private rolledUpHour: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private readonly written = new Map<string, MinuteSummary | null>();

  public constructor(
    @Inject(LOAD_DB) private readonly db: LoadDb,
    private readonly sampler: LoadSamplerService,
    private readonly summary: LoadSummaryDomainService,
    private readonly context: LoadContextService,
    private readonly annotations: LoadAnnotationService,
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
    const now = this.clock.now();
    await this.writeMinutes(startOf(now, MS_PER_MINUTE).toISOString());
    const hour = startOf(now, MS_PER_HOUR);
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
      [...groups].map(([key, { group, samples }]) => ({
        key: `${minute}/${key}`,
        minute,
        group,
        summary: this.summary.summarize(samples),
      })),
    );
    if (parts.length === 0) {
      return;
    }
    await this.readWritten(parts);
    const rows = parts.map(({ key, minute, group, summary }) => {
      const before = this.written.get(key) ?? null;
      const merged =
        before === null ? summary : this.summary.merge(before, summary);
      return {
        minute: new Date(minute),
        samples: merged.samples,
        ...figuresRow(group, merged),
      };
    });
    await this.db
      .insertInto("load_minute")
      .values(rows)
      .onConflict((conflict) =>
        conflict.columns(["minute", ...FIGURE_KEY]).doUpdateSet((update) => ({
          samples: update.ref("excluded.samples"),
          cpu_median: update.ref("excluded.cpu_median"),
          cpu_peak: update.ref("excluded.cpu_peak"),
          memory_median: update.ref("excluded.memory_median"),
          memory_peak: update.ref("excluded.memory_peak"),
        })),
      )
      .execute();
  }

  private async readWritten(
    parts: readonly { key: string; minute: string }[],
  ): Promise<void> {
    const unknown = parts.filter(({ key }) => !this.written.has(key));
    if (unknown.length === 0) {
      return;
    }
    const rows = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .where(
        "minute",
        "in",
        [...new Set(unknown.map(({ minute }) => minute))].map(
          (minute) => new Date(minute),
        ),
      )
      .execute();
    const found = new Map<string, MinuteSummary>();
    for (const row of rows) {
      const group = readGroupKey({
        subject: row.subject,
        subjectId: row.subject_id,
        part: row.part,
      });
      if (group !== null) {
        found.set(`${row.minute.toISOString()}/${groupKeyOf(group)}`, {
          samples: row.samples,
          cpuMedian: row.cpu_median,
          cpuPeak: row.cpu_peak,
          memoryMedian: row.memory_median,
          memoryPeak: row.memory_peak,
        });
      }
    }
    for (const { key } of unknown) {
      this.written.set(key, found.get(key) ?? null);
    }
  }

  private async rollUp(currentHour: Date): Promise<void> {
    const latest = await this.db
      .selectFrom("load_hour")
      .select("hour")
      .orderBy("hour", "desc")
      .limit(1)
      .executeTakeFirst();
    const from =
      latest === undefined
        ? new Date(
            currentHour.getTime() - this.retention.minuteDays * MS_PER_DAY,
          )
        : new Date(latest.hour.getTime() + MS_PER_HOUR);
    const minutes = await this.db
      .selectFrom("load_minute")
      .selectAll()
      .where("minute", ">=", from)
      .where("minute", "<", currentHour)
      .execute();
    const hours = new Map<
      string,
      { hour: Date; group: LoadGroupKey; minutes: MinuteSummary[] }
    >();
    for (const row of minutes) {
      const hour = startOf(row.minute, MS_PER_HOUR);
      const group = readGroupKey({
        subject: row.subject,
        subjectId: row.subject_id,
        part: row.part,
      });
      if (group === null) {
        continue;
      }
      const key = `${hour.toISOString()}/${groupKeyOf(group)}`;
      const known = hours.get(key) ?? { hour, group, minutes: [] };
      known.minutes.push({
        samples: row.samples,
        cpuMedian: row.cpu_median,
        cpuPeak: row.cpu_peak,
        memoryMedian: row.memory_median,
        memoryPeak: row.memory_peak,
      });
      hours.set(key, known);
    }
    const rows = [...hours.values()].map(({ hour, group, minutes: those }) => {
      const summary = this.summary.rollUp(those);
      return { hour, minutes: summary.minutes, ...figuresRow(group, summary) };
    });
    if (rows.length === 0) {
      return;
    }
    await this.db
      .insertInto("load_hour")
      .values(rows)
      .onConflict((conflict) =>
        conflict.columns(["hour", ...FIGURE_KEY]).doUpdateSet((update) => ({
          minutes: update.ref("excluded.minutes"),
          cpu_median: update.ref("excluded.cpu_median"),
          cpu_peak: update.ref("excluded.cpu_peak"),
          memory_median: update.ref("excluded.memory_median"),
          memory_peak: update.ref("excluded.memory_peak"),
        })),
      )
      .execute();
  }

  private async trim(now: Date): Promise<void> {
    const before = (days: number) =>
      new Date(now.getTime() - days * MS_PER_DAY);
    await this.db
      .deleteFrom("load_minute")
      .where("minute", "<", before(this.retention.minuteDays))
      .execute();
    await this.db
      .deleteFrom("load_hour")
      .where("hour", "<", before(this.retention.hourDays))
      .execute();
    await this.db
      .deleteFrom("load_annotation")
      .where("at", "<", before(this.retention.hourDays))
      .execute();
  }
}
