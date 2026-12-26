import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ReturnedTaskTable {
  org_id: string;
  task_id: string;
  owner: string;
  stage: "returning" | "following" | "returned";
  conversations: "not-asked" | "pending" | "deleted";
  created_at: Date;
}

export const RETURNED_TASK_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  stage: { kind: "text", nullable: false, optional: false },
  conversations: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<ReturnedTaskTable>;
