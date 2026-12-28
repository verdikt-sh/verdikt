import { Injectable } from "@nestjs/common";
import type { Amount } from "@repo/core/modules/cost/domain/cost-amount/cost-amount.types";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type {
  CostChoice,
  CostDimension,
  CostNames,
  CostReport,
  CostRow,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import {
  CalendarDomainService,
  type Span,
} from "@repo/core/modules/cost/domain/services/calendar/calendar.domain-service";
import { CostAmountDomainService } from "@repo/core/modules/cost/domain/services/cost-amount/cost-amount.domain-service";
import { CostGroupDomainService } from "@repo/core/modules/cost/domain/services/cost-group/cost-group.domain-service";

export interface CostTableInput {
  by: CostDimension;
  thenBy: CostDimension | null;
  now: readonly CostLine[];
  before: readonly CostLine[] | null;
  names: CostNames;
}

export interface CostSum {
  at: number;
  usdNanos: number;
}

export interface CostBarsInput extends Span {
  until: number;
  timeZone: string;
}

interface Group {
  key: string | null;
  now: CostLine[];
  before: CostLine[];
}

const DATES: ReadonlySet<CostDimension> = new Set(["day", "week", "month"]);
const ONLY_ITS_PERIOD: ReadonlySet<CostDimension> = new Set([
  "task",
  "session",
  "work",
  ...DATES,
]);

function writtenAt(at: number): string {
  return new Date(at).toISOString();
}

function noValueLast(
  one: { key: string | null },
  other: { key: string | null },
): number {
  return Number(one.key === null) - Number(other.key === null);
}

function momentsOf(
  lines: readonly CostLine[],
): Pick<CostRow, "startedAt" | "lastActivityAt"> {
  if (lines.length === 0) {
    return { startedAt: null, lastActivityAt: null };
  }
  let first = Infinity;
  let last = -Infinity;
  for (const { firstAt, lastAt } of lines) {
    first = Math.min(first, firstAt);
    last = Math.max(last, lastAt);
  }
  return { startedAt: writtenAt(first), lastActivityAt: writtenAt(last) };
}

@Injectable()
export class CostTableDomainService {
  public constructor(
    private readonly groups: CostGroupDomainService,
    private readonly amounts: CostAmountDomainService,
    private readonly calendar: CalendarDomainService,
  ) {}

  public amountOf(lines: readonly CostLine[], { tasks }: CostNames): Amount {
    return this.amounts.of(lines, (taskId) =>
      this.groups.taskNameOf(tasks.get(taskId) ?? null),
    );
  }

  public rows(input: CostTableInput): CostRow[] {
    return this.grouped(input)
      .flatMap((group) => this.rowOf(group, input))
      .toSorted(
        (one, other) =>
          noValueLast(one, other) ||
          (other.amount.usd ?? 0) - (one.amount.usd ?? 0) ||
          one.name.localeCompare(other.name, "en"),
      );
  }

  public bars(
    sums: readonly CostSum[],
    { from, to, until, timeZone }: CostBarsInput,
  ): Pick<CostReport, "bars" | "barSize"> {
    const barSize = this.calendar.sizeOf({ from, to });
    const kind = { size: barSize, timeZone };
    const spent = new Map<number, number>();
    for (const { at, usdNanos } of sums) {
      const start = this.calendar.bucketOf(at, kind).at;
      spent.set(start, (spent.get(start) ?? 0) + usdNanos);
    }
    return {
      barSize,
      bars: this.calendar.between({ from, to: until }, kind).map(({ at }) => ({
        at: writtenAt(at),
        usd: this.amounts.usdOf([{ usdNanos: spent.get(at) ?? 0 }]),
      })),
    };
  }

  public choices(
    by: CostDimension,
    { lines, names }: { lines: readonly CostLine[]; names: CostNames },
  ): CostChoice[] {
    const input = { by, thenBy: null, now: lines, before: null, names };
    return this.grouped(input)
      .flatMap(({ key, now }) =>
        now
          .slice(0, 1)
          .map((line) => ({ key, ...this.groups.nameOf(by, { line, names }) })),
      )
      .toSorted(
        (one, other) =>
          noValueLast(one, other) || one.name.localeCompare(other.name, "en"),
      );
  }

  private grouped({ by, now, before, names }: CostTableInput): Group[] {
    const keyOf = this.groups.keyOf(by, names);
    const groups = new Map<string | null, Group>();
    const groupOf = (line: CostLine): Group => {
      const key = keyOf(line);
      const group = groups.get(key) ?? { key, now: [], before: [] };
      groups.set(key, group);
      return group;
    };
    for (const line of now) {
      groupOf(line).now.push(line);
    }
    for (const line of before ?? []) {
      groupOf(line).before.push(line);
    }
    return [...groups.values()].filter(
      (group) => group.now.length > 0 || !ONLY_ITS_PERIOD.has(by),
    );
  }

  private rowOf({ key, now, before }: Group, input: CostTableInput): CostRow[] {
    const { by, names } = input;
    return [...now.slice(0, 1), ...before.slice(0, 1)]
      .slice(0, 1)
      .map((line) => ({
        key,
        ...this.groups.nameOf(by, { line, names }),
        only: this.groups.onlyOf(by, { line, names }),
        amount: this.amountOf(now, names),
        previous:
          input.before === null || DATES.has(by)
            ? null
            : this.amountOf(before, names),
        top: this.topOf(now, input),
        ...momentsOf(DATES.has(by) ? [] : now),
        target: this.groups.targetOf(by, { line, names }),
      }));
  }

  private topOf(
    lines: readonly CostLine[],
    { thenBy, names }: CostTableInput,
  ): CostRow["top"] {
    if (thenBy === null) {
      return null;
    }
    const spent = Map.groupBy(lines, this.groups.keyOf(thenBy, names));
    spent.delete(null);
    let top: CostRow["top"] = null;
    for (const some of spent.values()) {
      const usd = this.amounts.usdOf(some);
      const [line] = some;
      if (line !== undefined && usd > (top?.usd ?? 0)) {
        top = { name: this.groups.nameOf(thenBy, { line, names }).name, usd };
      }
    }
    return top;
  }
}
