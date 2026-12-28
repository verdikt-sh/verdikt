import { Injectable } from "@nestjs/common";
import type { CostBarSize } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";

export interface BucketKind {
  size: CostBarSize;
  timeZone: string;
}

export interface Bucket {
  key: string;
  at: number;
}

export interface Span {
  from: number;
  to: number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const QUARTER_MS = 15 * MINUTE_MS;
const DAYS_IN_WEEK = 7;
const MONDAY_SHIFT = 6;
const DATE_CHARS = 10;
const HOURS_UNTIL = 36 * HOUR_MS;
const DAYS_UNTIL = 100 * DAY_MS;
const WEEKS_UNTIL = 366 * DAY_MS;

function dateOf(local: number): string {
  return new Date(local).toISOString().slice(0, DATE_CHARS);
}

function floor(local: number, size: CostBarSize): number {
  if (size === "hour") {
    return Math.floor(local / HOUR_MS) * HOUR_MS;
  }
  const day = new Date(Math.floor(local / DAY_MS) * DAY_MS);
  if (size === "week") {
    day.setUTCDate(
      day.getUTCDate() - ((day.getUTCDay() + MONDAY_SHIFT) % DAYS_IN_WEEK),
    );
  }
  if (size === "month") {
    day.setUTCDate(1);
  }
  return day.getTime();
}

@Injectable()
export class CalendarDomainService {
  private readonly formats = new Map<string, Intl.DateTimeFormat>();
  private readonly offsets = new Map<string, Map<number, number>>();

  public sizeOf({ from, to }: Span): CostBarSize {
    const length = to - from;
    if (length <= HOURS_UNTIL) {
      return "hour";
    }
    if (length <= DAYS_UNTIL) {
      return "day";
    }
    return length <= WEEKS_UNTIL ? "week" : "month";
  }

  public bucketOf(at: number, { size, timeZone }: BucketKind): Bucket {
    const offset = this.offsetOf(at, timeZone);
    const start = floor(at + offset, size);
    if (size === "hour") {
      const instant = start - offset;
      return { key: new Date(instant).toISOString(), at: instant };
    }
    return { key: dateOf(start), at: this.instantOf(start, timeZone) };
  }

  public dayOf(at: number, timeZone: string): string {
    return dateOf(at + this.offsetOf(at, timeZone));
  }

  public startOf(day: string, size: "week" | "month"): string {
    return dateOf(floor(Date.parse(day), size));
  }

  public between({ from, to }: Span, kind: BucketKind): Bucket[] {
    const buckets: Bucket[] = [];
    let bucket = this.bucketOf(from, kind);
    while (bucket.at < to) {
      buckets.push(bucket);
      bucket = this.after(bucket, kind);
    }
    return buckets;
  }

  private after(bucket: Bucket, kind: BucketKind): Bucket {
    const { size, timeZone } = kind;
    if (size === "hour") {
      return this.bucketOf(bucket.at + HOUR_MS, kind);
    }
    const local = new Date(bucket.key);
    if (size === "month") {
      local.setUTCMonth(local.getUTCMonth() + 1);
    } else {
      local.setUTCDate(
        local.getUTCDate() + (size === "week" ? DAYS_IN_WEEK : 1),
      );
    }
    const start = local.getTime();
    return { key: dateOf(start), at: this.instantOf(start, timeZone) };
  }

  private instantOf(local: number, timeZone: string): number {
    const near = local - this.offsetOf(local, timeZone);
    const at = local - this.offsetOf(near, timeZone);
    return at + this.offsetOf(at, timeZone) < local ? near : at;
  }

  private offsetOf(at: number, timeZone: string): number {
    const day = Math.floor(at / DAY_MS) * DAY_MS;
    const offset = this.offsetAt(day, timeZone);
    return offset === this.offsetAt(day + DAY_MS, timeZone)
      ? offset
      : this.offsetAt(Math.floor(at / QUARTER_MS) * QUARTER_MS, timeZone);
  }

  private offsetAt(at: number, timeZone: string): number {
    const known = this.offsets.get(timeZone) ?? new Map<number, number>();
    this.offsets.set(timeZone, known);
    const offset = known.get(at) ?? this.readOffset(at, timeZone);
    known.set(at, offset);
    return offset;
  }

  private readOffset(at: number, timeZone: string): number {
    const parts = Object.fromEntries(
      this.formatOf(timeZone)
        .formatToParts(at)
        .map(({ type, value }) => [type, Number(value)]),
    );
    const local = Date.UTC(
      parts.year ?? 0,
      (parts.month ?? 1) - 1,
      parts.day ?? 1,
      parts.hour ?? 0,
      parts.minute ?? 0,
    );
    return local - at;
  }

  private formatOf(timeZone: string): Intl.DateTimeFormat {
    const known = this.formats.get(timeZone) ?? null;
    if (known !== null) {
      return known;
    }
    const format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    this.formats.set(timeZone, format);
    return format;
  }
}
