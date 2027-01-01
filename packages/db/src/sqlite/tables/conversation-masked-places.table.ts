import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ConversationMaskedPlacesTable {
  conversation_id: string;
  places_json: string;
  created_at: Date;
  updated_at: Date;
}

export const CONVERSATION_MASKED_PLACES_COLUMNS = {
  conversation_id: { kind: "text", nullable: false, optional: false },
  places_json: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<ConversationMaskedPlacesTable>;
