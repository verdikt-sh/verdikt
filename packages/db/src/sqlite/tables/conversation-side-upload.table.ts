import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ConversationSideUploadTable {
  id: string;
  upload_id: string;
  path: string;
  copy_id: string;
  hash: string;
  bytes: number;
  next_seq: number;
  sent_hash: string | null;
  state: string;
  created_at: Date;
  updated_at: Date;
}

export const CONVERSATION_SIDE_UPLOAD_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  upload_id: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  copy_id: { kind: "text", nullable: false, optional: false },
  hash: { kind: "text", nullable: false, optional: false },
  bytes: { kind: "number", nullable: false, optional: false },
  next_seq: { kind: "number", nullable: false, optional: false },
  sent_hash: { kind: "text", nullable: true, optional: true },
  state: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<ConversationSideUploadTable>;
