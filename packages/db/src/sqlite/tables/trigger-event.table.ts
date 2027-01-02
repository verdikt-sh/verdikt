import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TriggerEventTable {
  id: string;
  automation_id: string;
  event_key: string;
  title: string;
  at: Date;
  by_id: string | null;
  by_name: string | null;
  fields: string;
  state: string;
  found_at: Date;
  last_seen_at: Date;
}

export const TRIGGER_EVENT_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  automation_id: { kind: "text", nullable: false, optional: false },
  event_key: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: false, optional: false },
  at: { kind: "timestamp", nullable: false, optional: false },
  by_id: { kind: "text", nullable: true, optional: true },
  by_name: { kind: "text", nullable: true, optional: true },
  fields: { kind: "text", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
  found_at: { kind: "timestamp", nullable: false, optional: false },
  last_seen_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<TriggerEventTable>;
