import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface PickedUpTaskTable {
  task_id: string;
  org_id: string;
  member_id: string;
  member_name: string;
  title: string;
  repo_name: string;
  task_folder: string | null;
  put_down_at: Date | null;
  member_task_state: string;
  state: string;
  created_at: Date;
  updated_at: Date;
}

export const PICKED_UP_TASK_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  member_name: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: false, optional: false },
  task_folder: { kind: "text", nullable: true, optional: true },
  put_down_at: { kind: "timestamp", nullable: true, optional: true },
  member_task_state: { kind: "text", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<PickedUpTaskTable>;
