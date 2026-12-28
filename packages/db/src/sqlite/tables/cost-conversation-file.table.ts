import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CostConversationFileTable {
  session_id: string;
  conversation_file: string;
}

export const COST_CONVERSATION_FILE_COLUMNS = {
  session_id: { kind: "text", nullable: false, optional: false },
  conversation_file: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<CostConversationFileTable>;
