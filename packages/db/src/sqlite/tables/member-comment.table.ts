import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberCommentTable {
  id: string;
  org_id: string;
  owner: string;
  thread_id: string;
  body: string;
  edited_at: Date | null;
  written_with: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export const MEMBER_COMMENT_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  thread_id: { kind: "text", nullable: false, optional: false },
  body: { kind: "text", nullable: false, optional: false },
  edited_at: { kind: "timestamp", nullable: true, optional: true },
  written_with: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  deleted_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<MemberCommentTable>;
