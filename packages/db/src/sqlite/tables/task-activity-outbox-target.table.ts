import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskActivityOutboxTargetTable {
  org_id: string;
}

export const TASK_ACTIVITY_OUTBOX_TARGET_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<TaskActivityOutboxTargetTable>;
