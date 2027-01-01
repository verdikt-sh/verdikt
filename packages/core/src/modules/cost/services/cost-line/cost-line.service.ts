import { Inject, Injectable } from "@nestjs/common";
import {
  COST_DB,
  type CostDb,
  type CostTables,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type { CostSum } from "@repo/core/modules/cost/domain/services/cost-table/cost-table.domain-service";
import {
  skillOf,
  stepOf,
} from "@repo/core/modules/cost/mappers/cost-entry.mapper";
import { gapReasonOf } from "@repo/core/modules/cost/mappers/cost-gap.mapper";
import type { CostReader } from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import {
  type FlowCostStep,
  FlowService,
} from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { CostPlaceTable } from "@repo/db/sqlite/tables/cost-place.table";
import type {
  ExpressionBuilder,
  ExpressionWrapper,
  Selectable,
  SqlBool,
} from "kysely";

export interface CostPeriod {
  from: number | null;
  to: number;
}

export type DayOf = (at: number) => string;

export interface CostLinesAsk {
  reader: CostReader;
  taskId: string | null;
  period: CostPeriod | null;
  dayOf: DayOf | null;
}

type PlaceRow = Selectable<CostPlaceTable>;
type OwnedTable = "cost_gap" | "cost_place";
type OwnedWhere = (
  eb: ExpressionBuilder<CostTables, OwnedTable>,
) => ExpressionWrapper<CostTables, OwnedTable, SqlBool>;
type StoredMoment = Date | string;

interface PlaceSum {
  place_id: number;
  usd_nanos: number;
  replies: number;
  unpriced_replies: number;
  first: StoredMoment;
  last: StoredMoment;
}

interface SummedAsk extends Pick<CostLinesAsk, "dayOf" | "reader"> {
  places: ReadonlyMap<number, PlaceRow>;
}

function askedOf({ reader, taskId }: CostLinesAsk): OwnedWhere {
  const { personal, attached, spaces, everyone } = reader;
  return (eb) =>
    eb.and([
      ...(taskId === null ? [] : [eb("task_id", "=", taskId)]),
      eb.or([
        ...(personal
          ? [
              eb.and([
                eb("org_id", "not in", [...attached]),
                eb("received", "=", false),
              ]),
            ]
          : []),
        ...[...spaces].map(([orgId, me]) =>
          eb.and([
            eb("org_id", "=", orgId),
            ...(everyone.has(orgId) ? [] : [eb("member_id", "=", me)]),
          ]),
        ),
      ]),
    ]);
}

function listed(
  eb: ExpressionBuilder<CostTables, "cost_entry" | "cost_place" | "cost_slot">,
  placeIds: readonly number[],
) {
  const list = eb.val(JSON.stringify([...new Set(placeIds)]));
  return eb
    .selectFrom(eb.fn<{ value: number }>("json_each", [list]).as("kept"))
    .select("kept.value");
}

function keyOf(placeId: number | null, day: string | null): string {
  return `${String(placeId ?? "")}:${day ?? ""}`;
}

function timeOf(moment: StoredMoment): number {
  return new Date(moment).getTime();
}

function memberOf(
  { org_id, member_id }: Pick<PlaceRow, "member_id" | "org_id">,
  { spaces }: CostReader,
): string | null {
  const me = spaces.get(org_id) ?? member_id;
  return member_id === me ? null : member_id;
}

function lineOf(
  place: PlaceRow,
  { day, reader }: { day: string | null; reader: CostReader },
): CostLine {
  return {
    placeId: place.id,
    orgId: place.org_id,
    memberId: memberOf(place, reader),
    received: place.received,
    taskId: place.task_id,
    sessionId: place.session_id,
    step: stepOf(place),
    skill: skillOf(place),
    agent: place.agent,
    model: place.model,
    day,
    firstAt: Infinity,
    lastAt: -Infinity,
    usdNanos: 0,
    replies: 0,
    unpricedReplies: 0,
    gap: null,
  };
}

function linesOf(
  sums: readonly PlaceSum[],
  { places, dayOf, reader }: SummedAsk,
): CostLine[] {
  const lines = new Map<string, CostLine>();
  for (const sum of sums) {
    const place = places.get(sum.place_id) ?? null;
    if (place !== null) {
      const first = timeOf(sum.first);
      const day = dayOf?.(first) ?? null;
      const key = keyOf(sum.place_id, day);
      const line = lines.get(key) ?? lineOf(place, { day, reader });
      lines.set(key, line);
      line.firstAt = Math.min(line.firstAt, first);
      line.lastAt = Math.max(line.lastAt, timeOf(sum.last));
      line.usdNanos += sum.usd_nanos;
      line.replies += sum.replies;
      line.unpricedReplies += sum.unpriced_replies;
    }
  }
  return [...lines.values()];
}

function stepOfGap(
  played: FlowCostStep | null,
  counted: CostLine | null,
): Pick<CostLine, "step" | "skill"> {
  if (played === null) {
    return { step: counted?.step ?? null, skill: counted?.skill ?? null };
  }
  const { skill, skillPersonal, ...step } = played;
  return {
    step,
    skill: skill === null ? null : { name: skill, personal: skillPersonal },
  };
}

@Injectable()
export class CostLineService {
  public constructor(
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
  ) {}

  public async read(ask: CostLinesAsk): Promise<CostLine[]> {
    const sums = await this.sums(ask);
    const ids = sums.map(({ place_id }) => place_id);
    const places = await this.db
      .selectFrom("cost_place")
      .selectAll()
      .where("id", "in", (eb) => listed(eb, ids))
      .where((eb) => askedOf(ask)(eb))
      .execute();
    const byId = new Map(places.map((place) => [place.id, place]));
    const counted = linesOf(sums, { ...ask, places: byId });
    return [...counted, ...(await this.gaps(ask, counted))];
  }

  public async timed(
    lines: readonly CostLine[],
    {
      period: { from, to },
      dayOf,
    }: Pick<CostLinesAsk, "dayOf"> & {
      period: CostPeriod;
    },
  ): Promise<CostLine[]> {
    const ids = lines.flatMap(({ placeId }) => placeId ?? []);
    const rows = await this.db
      .selectFrom("cost_entry")
      .select(({ fn }) => [
        "place_id",
        fn.min<StoredMoment>("at").as("first"),
        fn.max<StoredMoment>("at").as("last"),
      ])
      .where("slot_at", "<", new Date(to))
      .$if(from !== null, (query) =>
        query.where("slot_at", ">=", new Date(from ?? 0)),
      )
      .where("place_id", "in", (eb) => listed(eb, ids))
      .groupBy(dayOf === null ? ["place_id"] : ["place_id", "slot_at"])
      .execute();
    const moments = new Map<string, { firstAt: number; lastAt: number }>();
    for (const row of rows) {
      const firstAt = timeOf(row.first);
      const lastAt = timeOf(row.last);
      const key = keyOf(row.place_id, dayOf?.(firstAt) ?? null);
      const known = moments.get(key) ?? { firstAt, lastAt };
      moments.set(key, {
        firstAt: Math.min(known.firstAt, firstAt),
        lastAt: Math.max(known.lastAt, lastAt),
      });
    }
    return lines.map((line) => ({
      ...line,
      ...moments.get(keyOf(line.placeId, line.day)),
    }));
  }

  public async slots(
    lines: readonly CostLine[],
    { from, to }: CostPeriod,
  ): Promise<CostSum[]> {
    const ids = lines.flatMap(({ placeId }) => placeId ?? []);
    const rows = await this.db
      .selectFrom("cost_slot")
      .select(({ fn }) => [
        "slot_at",
        fn.sum<number>("usd_nanos").as("usd_nanos"),
      ])
      .where("slot_at", "<", new Date(to))
      .$if(from !== null, (query) =>
        query.where("slot_at", ">=", new Date(from ?? 0)),
      )
      .where("place_id", "in", (eb) => listed(eb, ids))
      .groupBy("slot_at")
      .execute();
    return rows.map(({ slot_at, usd_nanos }) => ({
      at: slot_at.getTime(),
      usdNanos: usd_nanos,
    }));
  }

  private sums({ taskId, period, dayOf }: CostLinesAsk): Promise<PlaceSum[]> {
    const from = period?.from ?? null;
    return this.db
      .selectFrom("cost_slot")
      .select(({ fn }) => [
        "place_id",
        fn.sum<number>("usd_nanos").as("usd_nanos"),
        fn.sum<number>("replies").as("replies"),
        fn.sum<number>("unpriced_replies").as("unpriced_replies"),
        fn.min<StoredMoment>("slot_at").as("first"),
        fn.max<StoredMoment>("slot_at").as("last"),
      ])
      .$if(taskId !== null, (query) =>
        query.where("place_id", "in", (eb) =>
          eb
            .selectFrom("cost_place")
            .select("id")
            .where("task_id", "=", taskId ?? ""),
        ),
      )
      .$if(period !== null, (query) =>
        query.where("slot_at", "<", new Date(period?.to ?? 0)),
      )
      .$if(from !== null, (query) =>
        query.where("slot_at", ">=", new Date(from ?? 0)),
      )
      .groupBy(dayOf === null ? ["place_id"] : ["place_id", "slot_at"])
      .execute();
  }

  private async gaps(
    ask: CostLinesAsk,
    counted: readonly CostLine[],
  ): Promise<CostLine[]> {
    const { period, dayOf } = ask;
    const from = period?.from ?? null;
    const rows = await this.db
      .selectFrom("cost_gap")
      .select([
        "org_id",
        "member_id",
        "task_id",
        "session_id",
        "conversation_id",
        "agent",
        "reason",
      ])
      .select("received")
      .select(["from_at", "to_at"])
      .where((eb) => askedOf(ask)(eb))
      .$if(period !== null, (query) =>
        query.where("from_at", "<", new Date(period?.to ?? 0)),
      )
      .$if(from !== null, (query) =>
        query.where("to_at", ">=", new Date(from ?? 0)),
      )
      .execute();
    if (rows.length === 0) {
      return [];
    }
    const steps = await this.flows.costStepsOf(
      rows.map(({ session_id }) => session_id),
    );
    const moved = await this.sessions.kept.movedAmong(
      rows.flatMap(({ conversation_id, reason, received }) =>
        reason === "file-gone" && !received ? [conversation_id] : [],
      ),
    );
    const places = new Map(counted.map((line) => [line.sessionId, line]));
    return rows.map((row) => {
      const firstAt = Math.max(row.from_at.getTime(), from ?? -Infinity);
      return {
        placeId: null,
        orgId: row.org_id,
        memberId: memberOf(row, ask.reader),
        received: row.received,
        taskId: row.task_id,
        sessionId: row.session_id,
        ...stepOfGap(
          steps.get(row.session_id) ?? null,
          places.get(row.session_id) ?? null,
        ),
        agent: row.agent,
        model: null,
        day: dayOf?.(firstAt) ?? null,
        firstAt,
        lastAt: Math.min(row.to_at.getTime(), (period?.to ?? Infinity) - 1),
        usdNanos: 0,
        replies: 0,
        unpricedReplies: 0,
        gap: moved.has(row.conversation_id)
          ? "only-on-server"
          : gapReasonOf(row.reason),
      };
    });
  }
}
