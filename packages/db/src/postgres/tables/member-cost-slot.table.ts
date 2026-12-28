import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberCostSlotTable {
  org_id: string;
  member_id: string;
  id: string;
  slot_at: Date;
  task_id: string;
  session_id: string;
  run_id: string | null;
  step_seq: number | null;
  attempt: number | null;
  flow: string | null;
  flow_personal: boolean;
  step: string | null;
  skill: string | null;
  skill_personal: boolean;
  agent: string;
  model: string;
  input_tokens: string;
  cache_read_tokens: string;
  cache_write_short_tokens: string;
  cache_write_long_tokens: string;
  output_tokens: string;
  web_searches: number;
  replies: number;
  usd_nanos: string;
  unpriced_replies: number;
  sync_seq: string;
  received_at: Date;
}

export const MEMBER_COST_SLOT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  id: { kind: "text", nullable: false, optional: false },
  slot_at: { kind: "timestamp", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: true, optional: true },
  step_seq: { kind: "number", nullable: true, optional: true },
  attempt: { kind: "number", nullable: true, optional: true },
  flow: { kind: "text", nullable: true, optional: true },
  flow_personal: { kind: "boolean", nullable: false, optional: false },
  step: { kind: "text", nullable: true, optional: true },
  skill: { kind: "text", nullable: true, optional: true },
  skill_personal: { kind: "boolean", nullable: false, optional: false },
  agent: { kind: "text", nullable: false, optional: false },
  model: { kind: "text", nullable: false, optional: false },
  input_tokens: { kind: "text", nullable: false, optional: false },
  cache_read_tokens: { kind: "text", nullable: false, optional: false },
  cache_write_short_tokens: { kind: "text", nullable: false, optional: false },
  cache_write_long_tokens: { kind: "text", nullable: false, optional: false },
  output_tokens: { kind: "text", nullable: false, optional: false },
  web_searches: { kind: "number", nullable: false, optional: false },
  replies: { kind: "number", nullable: false, optional: false },
  usd_nanos: { kind: "text", nullable: false, optional: false },
  unpriced_replies: { kind: "number", nullable: false, optional: false },
  sync_seq: { kind: "text", nullable: false, optional: false },
  received_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberCostSlotTable>;
