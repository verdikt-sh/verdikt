import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TriggerReadingTable {
  automation_id: string;
  first_read_at: Date | null;
  since: Date | null;
  looked_at: Date;
  next_look_at: Date | null;
  failure: string | null;
  failing_since: Date | null;
  problem: string | null;
  told_at: Date | null;
  tries: number;
  stop: string | null;
  stopped_at: Date | null;
  resumed_at: Date | null;
  key_owner: string | null;
}

export const TRIGGER_READING_COLUMNS = {
  automation_id: { kind: "text", nullable: false, optional: false },
  first_read_at: { kind: "timestamp", nullable: true, optional: true },
  since: { kind: "timestamp", nullable: true, optional: true },
  looked_at: { kind: "timestamp", nullable: false, optional: false },
  next_look_at: { kind: "timestamp", nullable: true, optional: true },
  failure: { kind: "text", nullable: true, optional: true },
  failing_since: { kind: "timestamp", nullable: true, optional: true },
  problem: { kind: "text", nullable: true, optional: true },
  told_at: { kind: "timestamp", nullable: true, optional: true },
  tries: { kind: "number", nullable: false, optional: false },
  stop: { kind: "text", nullable: true, optional: true },
  stopped_at: { kind: "timestamp", nullable: true, optional: true },
  resumed_at: { kind: "timestamp", nullable: true, optional: true },
  key_owner: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<TriggerReadingTable>;
