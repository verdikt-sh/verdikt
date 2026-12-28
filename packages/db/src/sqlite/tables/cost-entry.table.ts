import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CostEntryTable {
  id: string;
  place_id: number;
  session_id: string;
  slot_at: Date;
  at: Date;
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_short_tokens: number;
  cache_write_long_tokens: number;
  output_tokens: number;
  web_searches: number;
  prompt_tokens: number;
  speed: string;
  region: string | null;
  subagent: string | null;
  usd_nanos: number | null;
}

export const COST_ENTRY_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  place_id: { kind: "number", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  slot_at: { kind: "timestamp", nullable: false, optional: false },
  at: { kind: "timestamp", nullable: false, optional: false },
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
  prompt_tokens: { kind: "number", nullable: false, optional: false },
  speed: { kind: "text", nullable: false, optional: false },
  region: { kind: "text", nullable: true, optional: true },
  subagent: { kind: "text", nullable: true, optional: true },
  usd_nanos: { kind: "number", nullable: true, optional: true },
} as const satisfies TableColumns<CostEntryTable>;
