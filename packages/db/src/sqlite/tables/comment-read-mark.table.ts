import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CommentReadMarkTable {
  thread_id: string;
  comment_id: string;
}

export const COMMENT_READ_MARK_COLUMNS = {
  thread_id: { kind: "text", nullable: false, optional: false },
  comment_id: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<CommentReadMarkTable>;
