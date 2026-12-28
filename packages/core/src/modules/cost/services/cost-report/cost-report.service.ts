import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_EXCHANGE_REPOSITORY,
  type CostExchangeRepositoryPort,
} from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository.port";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type {
  CostChoices,
  CostDimension,
  CostFilter,
  CostKeep,
  CostLabels,
  CostRange,
  CostReport,
  CostReportAsk,
  CostReportSpace,
  CostScope,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { CalendarDomainService } from "@repo/core/modules/cost/domain/services/calendar/calendar.domain-service";
import { CostAmountDomainService } from "@repo/core/modules/cost/domain/services/cost-amount/cost-amount.domain-service";
import { CostGroupDomainService } from "@repo/core/modules/cost/domain/services/cost-group/cost-group.domain-service";
import { CostLabelDomainService } from "@repo/core/modules/cost/domain/services/cost-label/cost-label.domain-service";
import { CostTableDomainService } from "@repo/core/modules/cost/domain/services/cost-table/cost-table.domain-service";
import { CostLabelsService } from "@repo/core/modules/cost/services/cost-labels/cost-labels.service";
import {
  CostLineService,
  type CostPeriod,
  type DayOf,
} from "@repo/core/modules/cost/services/cost-line/cost-line.service";
import { CostNamesService } from "@repo/core/modules/cost/services/cost-names/cost-names.service";
import {
  type CostReader,
  CostReaderService,
} from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { COSTS_FEATURE } from "@repo/server-contract/protocol";

const CHOSEN_DIMENSIONS = [
  "task",
  "session",
  "flow",
  "step",
  "skill",
  "model",
  "agent",
  "member",
  "organisation",
  "repository",
] as const satisfies readonly CostDimension[];

const DATES: ReadonlySet<CostDimension> = new Set(["day", "week", "month"]);

interface Bars {
  now: readonly CostLine[];
  period: CostPeriod;
  dayFilters: readonly CostFilter[];
  dayOf: DayOf;
  timeZone: string;
  countedSince: string | null;
}

function periodOf({ from, to }: CostRange): CostPeriod {
  return { from: from === null ? null : Date.parse(from), to: Date.parse(to) };
}

@Injectable()
export class CostReportService {
  public constructor(
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly readers: CostReaderService,
    private readonly source: CostLineService,
    private readonly naming: CostNamesService,
    private readonly labels: CostLabelsService,
    private readonly labelling: CostLabelDomainService,
    private readonly groups: CostGroupDomainService,
    private readonly tables: CostTableDomainService,
    private readonly amounts: CostAmountDomainService,
    private readonly calendar: CalendarDomainService,
    private readonly clock: ClockService,
    @Inject(COST_EXCHANGE_REPOSITORY)
    private readonly exchanges: CostExchangeRepositoryPort,
    private readonly server: ServerService,
  ) {}

  public async report(ask: CostReportAsk): Promise<CostReport> {
    const { timeZone } = ask;
    const reader = await this.readers.of(ask.space);
    const period = periodOf(ask.range);
    const dayOf = (at: number) => this.calendar.dayOf(at, timeZone);
    const used = [ask.by, ask.thenBy, ...ask.filters.map(({ by }) => by)];
    const read = {
      reader,
      taskId: null,
      dayOf: used.some((one) => one !== null && DATES.has(one)) ? dayOf : null,
    };
    const everyNow = await this.source.read({ ...read, period });
    const everyBefore =
      ask.previous === null
        ? null
        : await this.source.read({ ...read, period: periodOf(ask.previous) });
    const every = [...everyNow, ...(everyBefore ?? [])];
    const { labels, keep } = await this.labelled(ask, { every, reader });
    const { by, thenBy, filters } = keep;
    const names = { ...(await this.naming.of(every, reader)), labels };
    const kept = this.groups.kept(everyNow, { filters, names });
    const now = DATES.has(by)
      ? kept
      : await this.source.timed(kept, { ...read, period });
    const before =
      everyBefore === null
        ? null
        : this.groups.kept(everyBefore, { filters, names });
    const countedSince = await this.countedSince(reader);
    return {
      scope: reader.everyone.size > 0 ? "everyone" : "me",
      ...(await this.exchangeIn(ask.space)),
      by,
      thenBy,
      filters,
      total: this.tables.amountOf(now, names),
      previous: before === null ? null : this.tables.amountOf(before, names),
      uncounted: this.amounts.uncountedIn(now),
      rows: this.tables.rows({ by, thenBy, now, before, names }),
      ...(await this.barsOf({
        now,
        period,
        dayFilters: filters.filter((filter) => DATES.has(filter.by)),
        dayOf,
        timeZone,
        countedSince,
      })),
      countedSince,
    };
  }

  public async choices(ask: CostScope): Promise<CostChoices> {
    const reader = await this.readers.of(ask.space);
    const lines = await this.source.read({
      reader,
      taskId: null,
      period: periodOf(ask.range),
      dayOf: null,
    });
    const labels = await this.labels.of(lines);
    const names = { ...(await this.naming.of(lines, reader)), labels };
    const chosen = CHOSEN_DIMENSIONS.filter(
      (by) =>
        by !== "organisation" || (reader.personal && reader.spaces.size > 0),
    );
    return {
      dimensions: [...chosen, ...this.labelling.dimensionsIn(labels)].map(
        (by) => ({
          by,
          values: this.tables.choices(by, { lines, names }),
        }),
      ),
    };
  }

  private async labelled(
    { by, thenBy, filters }: CostKeep,
    { every, reader }: { every: readonly CostLine[]; reader: CostReader },
  ): Promise<{ labels: CostLabels; keep: CostKeep }> {
    const keep = { by, thenBy, filters };
    if (!this.labelling.usesLabels(keep)) {
      return { labels: new Map(), keep };
    }
    const [labels, renamed] = await Promise.all([
      this.labels.of(every),
      this.labels.renamedFor(reader),
    ]);
    return { labels, keep: this.labelling.followed(keep, { labels, renamed }) };
  }

  private async barsOf({
    now,
    period,
    dayFilters,
    dayOf,
    timeZone,
    countedSince,
  }: Bars): Promise<Pick<CostReport, "bars" | "barSize">> {
    const slots = await this.source.slots(now, period);
    const sums =
      dayFilters.length === 0
        ? slots
        : slots.filter(({ at }) =>
            this.groups.isKeptDay(dayOf(at), dayFilters),
          );
    return this.tables.bars(sums, {
      ...this.shownPeriod(period, { now, countedSince }),
      timeZone,
    });
  }

  private shownPeriod(
    { from, to }: CostPeriod,
    {
      now,
      countedSince,
    }: { now: readonly CostLine[]; countedSince: string | null },
  ): { from: number; to: number; until: number } {
    const today = this.clock.now().getTime();
    let oldest = countedSince === null ? today : Date.parse(countedSince);
    let newest = today;
    for (const { firstAt, lastAt } of now) {
      oldest = Math.min(oldest, firstAt);
      newest = Math.max(newest, lastAt + 1);
    }
    const until = Math.min(to, newest);
    return from === null
      ? { from: oldest, to: until, until }
      : { from, to, until };
  }

  private async exchangeIn(
    space: CostReportSpace,
  ): Promise<Pick<CostReport, "othersAsOf" | "serverTooOld">> {
    if (space.kind === "mine") {
      return { othersAsOf: null, serverTooOld: false };
    }
    const { orgId } = space;
    const connection = await this.server.connection(orgId);
    const exchange = await this.exchanges.getById(orgId);
    return {
      othersAsOf:
        connection?.link === "unreachable"
          ? (exchange?.pulledAt?.toISOString() ?? null)
          : null,
      serverTooOld:
        connection !== null &&
        this.server.releaseOf(orgId) !== null &&
        !this.server.offers(orgId, COSTS_FEATURE),
    };
  }

  private async countedSince(reader: CostReader): Promise<string | null> {
    const rows = await this.db.selectFrom("cost_space").selectAll().execute();
    const exchanges = await this.exchanges.findAll();
    const [since = null] = [
      ...rows
        .filter(({ org_id }) =>
          reader.attached.has(org_id)
            ? reader.spaces.has(org_id)
            : reader.personal,
        )
        .map(({ counted_since }) => counted_since),
      ...exchanges
        .filter(({ orgId }) => reader.spaces.has(orgId))
        .flatMap(({ receivedSince }) => receivedSince ?? []),
    ]
      .map((at) => at.toISOString())
      .toSorted();
    return since;
  }
}
