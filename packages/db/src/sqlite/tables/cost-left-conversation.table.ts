import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CostLeftConversationTable {
  id: string;
  task_id: string;
  session_id: string;
  conversation_id: string;
  conversation_file: string;
  left_at: Date;
}

export const COST_LEFT_CONVERSATION_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  conversation_id: { kind: "text", nullable: false, optional: false },
  conversation_file: { kind: "text", nullable: false, optional: false },
  left_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<CostLeftConversationTable>;
