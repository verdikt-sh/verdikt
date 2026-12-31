import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface ConversationCopyTable {
  id: string;
  org_id: string;
  owner: string;
  task_id: string;
  session_id: string;
  conversation_id: string;
  chunks: number;
  pruned_chunks: Generated<number>;
  raw_bytes: number;
  stored_bytes: number;
  created_at: Date;
  updated_at: Date;
  deletion_asked_at: Generated<Date | null>;
  moved_at: Generated<Date | null>;
  side_of: Generated<string | null>;
  side_path: Generated<string | null>;
  whole_hash: Generated<string | null>;
  replaced_ids_json: Generated<string | null>;
  erased_at: Generated<Date | null>;
}

export const CONVERSATION_COPY_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  conversation_id: { kind: "text", nullable: false, optional: false },
  chunks: { kind: "number", nullable: false, optional: false },
  pruned_chunks: { kind: "number", nullable: false, optional: true },
  raw_bytes: { kind: "number", nullable: false, optional: false },
  stored_bytes: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  deletion_asked_at: { kind: "timestamp", nullable: true, optional: true },
  moved_at: { kind: "timestamp", nullable: true, optional: true },
  side_of: { kind: "text", nullable: true, optional: true },
  side_path: { kind: "text", nullable: true, optional: true },
  whole_hash: { kind: "text", nullable: true, optional: true },
  replaced_ids_json: { kind: "text", nullable: true, optional: true },
  erased_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<ConversationCopyTable>;
