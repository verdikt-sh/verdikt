import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SharedTaskNameTable {
  task_id: string;
  org_id: string;
  title: string;
  repo_name: string | null;
}

export const SHARED_TASK_NAME_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<SharedTaskNameTable>;
