import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskPanelTable {
  task_id: string;
  panel: string;
  last_session_id: string | null;
  saved_at: number;
  created_at: Date;
  updated_at: Date;
}

export const TASK_PANEL_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  panel: { kind: "text", nullable: false, optional: false },
  last_session_id: { kind: "text", nullable: true, optional: true },
  saved_at: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<TaskPanelTable>;
