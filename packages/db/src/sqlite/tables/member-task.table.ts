import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberTaskTable {
  id: string;
  org_id: string;
  owner: string;
  title: string;
  repo_name: string;
  repo_remote: string | null;
  branch: string | null;
  archived_at: Date | null;
  state: string;
  created_at: Date;
  updated_at: Date;
}

export const MEMBER_TASK_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  title: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: false, optional: false },
  repo_remote: { kind: "text", nullable: true, optional: true },
  branch: { kind: "text", nullable: true, optional: true },
  archived_at: { kind: "timestamp", nullable: true, optional: true },
  state: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberTaskTable>;
