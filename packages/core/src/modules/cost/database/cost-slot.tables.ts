import type { CostTables } from "@repo/core/modules/cost/database/cost.tables";
import type { CostSlotTable } from "@repo/db/sqlite/tables/cost-slot.table";
import type {
  ExpressionBuilder,
  Expression,
  InsertQueryBuilder,
  InsertResult,
  Selectable,
  SqlBool,
  UpdateQueryBuilder,
  UpdateResult,
} from "kysely";

export const SLOT_COLUMNS = [
  "place_id",
  "slot_at",
  "input_tokens",
  "cache_read_tokens",
  "cache_write_short_tokens",
  "cache_write_long_tokens",
  "output_tokens",
  "web_searches",
  "replies",
  "usd_nanos",
  "unpriced_replies",
] as const;

type QueuedSlots = InsertQueryBuilder<
  CostTables,
  "cost_slot_outbox",
  InsertResult
>;
type PlacedSlots = "cost_exchange" | "cost_place" | "cost_slot";

export type SlotsWhere = (
  eb: ExpressionBuilder<CostTables, PlacedSlots>,
) => Expression<SqlBool>;

function sharedSlots(which: SlotsWhere): SlotsWhere {
  return (eb) =>
    eb.and([
      eb("cost_place.id", "=", eb.ref("cost_slot.place_id")),
      eb("cost_place.received", "=", false),
      eb("cost_exchange.org_id", "=", eb.ref("cost_place.org_id")),
      eb("cost_exchange.member_id", "=", eb.ref("cost_place.member_id")),
      which(eb),
    ]);
}

export function countedInQueue(
  which: SlotsWhere,
): (
  update: UpdateQueryBuilder<
    CostTables,
    "cost_slot",
    "cost_slot",
    UpdateResult
  >,
) => UpdateQueryBuilder<CostTables, "cost_slot", PlacedSlots, UpdateResult> {
  return (update) =>
    update
      .from(["cost_place", "cost_exchange"])
      .set((eb) => ({ queued: eb("cost_slot.queued", "+", 1) }))
      .where(sharedSlots(which));
}

export function slotsQueued(
  which: SlotsWhere,
): (insert: QueuedSlots) => QueuedSlots {
  return (insert) =>
    insert
      .columns(["place_id", "slot_at", "revision"])
      .expression((eb) =>
        eb
          .selectFrom(["cost_slot", "cost_place", "cost_exchange"])
          .select([
            "cost_slot.place_id",
            "cost_slot.slot_at",
            "cost_slot.queued",
          ])
          .where(sharedSlots(which)),
      )
      .onConflict((conflict) =>
        conflict.columns(["place_id", "slot_at"]).doUpdateSet((update) => ({
          revision: update.ref("excluded.revision"),
        })),
      );
}

export function slotsIn(
  eb: ExpressionBuilder<CostTables, "cost_slot">,
  { placeIds, slotsAt }: { placeIds: number[]; slotsAt: Date[] },
): Expression<Omit<Selectable<CostSlotTable>, "queued">> {
  return eb
    .selectFrom("cost_entry")
    .select((sums) => {
      const { fn } = sums;
      return [
        "place_id",
        "slot_at",
        fn.sum<number>("input_tokens").as("input_tokens"),
        fn.sum<number>("cache_read_tokens").as("cache_read_tokens"),
        fn
          .sum<number>("cache_write_short_tokens")
          .as("cache_write_short_tokens"),
        fn.sum<number>("cache_write_long_tokens").as("cache_write_long_tokens"),
        fn.sum<number>("output_tokens").as("output_tokens"),
        fn.sum<number>("web_searches").as("web_searches"),
        fn.countAll<number>().as("replies"),
        fn.coalesce(fn.sum<number>("usd_nanos"), sums.val(0)).as("usd_nanos"),
        fn
          .countAll<number>()
          .filterWhere("usd_nanos", "is", null)
          .as("unpriced_replies"),
      ];
    })
    .where("place_id", "in", placeIds)
    .where("slot_at", "in", slotsAt)
    .groupBy(["place_id", "slot_at"]);
}
