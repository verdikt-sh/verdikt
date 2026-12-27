import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface CostSlotTable {
  place_id: number;
  slot_at: Date;
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_short_tokens: number;
  cache_write_long_tokens: number;
  output_tokens: number;
  web_searches: number;
  replies: number;
  usd_nanos: number;
  unpriced_replies: number;
  queued: Generated<number>;
}

export const COST_SLOT_COLUMNS = {
  place_id: { kind: "number", nullable: false, optional: false },
  slot_at: { kind: "timestamp", nullable: false, optional: false },
  input_tokens: { kind: "number", nullable: false, optional: false },
  cache_read_tokens: { kind: "number", nullable: false, optional: false },
  cache_write_short_tokens: {
    kind: "number",
    nullable: false,
    optional: false,
  },
  cache_write_long_tokens: { kind: "number", nullable: false, optional: false },
  output_tokens: { kind: "number", nullable: false, optional: false },
  web_searches: { kind: "number", nullable: false, optional: false },
  replies: { kind: "number", nullable: false, optional: false },
  usd_nanos: { kind: "number", nullable: false, optional: false },
  unpriced_replies: { kind: "number", nullable: false, optional: false },
  queued: { kind: "number", nullable: false, optional: true },
} as const satisfies TableColumns<CostSlotTable>;
