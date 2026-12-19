import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskActivityOutboxTable {
  org_id: string;
  task_id: string;
  revision: number;
}

export const TASK_ACTIVITY_OUTBOX_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<TaskActivityOutboxTable>;
