import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CostExchangeTable {
  org_id: string;
  member_id: string;
  who: string;
  cursor: number;
  received_since: Date | null;
  opened_at: Date;
  resent_at: Date | null;
  pulled_at: Date | null;
}

export const COST_EXCHANGE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  who: { kind: "text", nullable: false, optional: false },
  cursor: { kind: "number", nullable: false, optional: false },
  received_since: { kind: "timestamp", nullable: true, optional: true },
  opened_at: { kind: "timestamp", nullable: false, optional: false },
  resent_at: { kind: "timestamp", nullable: true, optional: true },
  pulled_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<CostExchangeTable>;

export interface CostSessionTable {
  org_id: string;
  session_id: string;
  member_id: string;
  task_id: string;
  title: string | null;
}

export const COST_SESSION_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<CostSessionTable>;

export interface CostSessionSentTable {
  org_id: string;
  session_id: string;
  task_id: string;
  agent: string;
  digest: string;
}

export const COST_SESSION_SENT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  agent: { kind: "text", nullable: false, optional: false },
  digest: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<CostSessionSentTable>;

export interface CostSlotOutboxTable {
  place_id: number;
  slot_at: Date;
  revision: number;
}

export const COST_SLOT_OUTBOX_COLUMNS = {
  place_id: { kind: "number", nullable: false, optional: false },
  slot_at: { kind: "timestamp", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<CostSlotOutboxTable>;

export interface CostForgetOutboxTable {
  org_id: string;
  task_id: string;
  revision: number;
}

export const COST_FORGET_OUTBOX_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<CostForgetOutboxTable>;
