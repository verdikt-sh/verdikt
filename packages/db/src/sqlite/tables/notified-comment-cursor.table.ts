import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface NotifiedCommentCursorTable {
  org_id: string;
  seq: number;
  created_at: Date;
  updated_at: Date;
}

export const NOTIFIED_COMMENT_CURSOR_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  seq: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<NotifiedCommentCursorTable>;
