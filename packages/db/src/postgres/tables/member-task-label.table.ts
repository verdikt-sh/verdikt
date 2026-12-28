import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberTaskLabelTable {
  task_id: string;
  key: string;
  org_id: string;
  value: string | null;
  origin_kind: string;
  origin_name: string | null;
  set_by: string;
  set_at: Date;
}

export const MEMBER_TASK_LABEL_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  key: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  value: { kind: "text", nullable: true, optional: true },
  origin_kind: { kind: "text", nullable: false, optional: false },
  origin_name: { kind: "text", nullable: true, optional: true },
  set_by: { kind: "text", nullable: false, optional: false },
  set_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberTaskLabelTable>;
