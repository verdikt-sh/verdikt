import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface NotifiedCommentTable {
  org_id: string;
  comment_id: string;
}

export const NOTIFIED_COMMENT_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  comment_id: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<NotifiedCommentTable>;
