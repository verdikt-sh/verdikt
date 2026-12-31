import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface AutomationOccurrenceTable {
  id: string;
  automation_id: string;
  automation_name: string;
  trigger: string;
  event_id: string | null;
  scheduled_for: Date | null;
  named_at: Date;
  state: string;
  reason: string | null;
  late_reason: string | null;
  missed_count: number | null;
  missed_to: Date | null;
  task_id: string;
  approved: boolean;
  hold: string | null;
  started_at: Date | null;
  result: string | null;
  ended_at: Date | null;
  failed_step: number | null;
  failed_step_name: string | null;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const AUTOMATION_OCCURRENCE_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  automation_id: { kind: "text", nullable: false, optional: false },
  automation_name: { kind: "text", nullable: false, optional: false },
  trigger: { kind: "text", nullable: false, optional: false },
  event_id: { kind: "text", nullable: true, optional: true },
  scheduled_for: { kind: "timestamp", nullable: true, optional: true },
  named_at: { kind: "timestamp", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
  reason: { kind: "text", nullable: true, optional: true },
  late_reason: { kind: "text", nullable: true, optional: true },
  missed_count: { kind: "number", nullable: true, optional: true },
  missed_to: { kind: "timestamp", nullable: true, optional: true },
  task_id: { kind: "text", nullable: false, optional: false },
  approved: { kind: "boolean", nullable: false, optional: false },
  hold: { kind: "text", nullable: true, optional: true },
  started_at: { kind: "timestamp", nullable: true, optional: true },
  result: { kind: "text", nullable: true, optional: true },
  ended_at: { kind: "timestamp", nullable: true, optional: true },
  failed_step: { kind: "number", nullable: true, optional: true },
  failed_step_name: { kind: "text", nullable: true, optional: true },
  archived_at: { kind: "timestamp", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<AutomationOccurrenceTable>;
