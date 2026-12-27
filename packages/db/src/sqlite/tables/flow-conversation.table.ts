import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FlowConversationTable {
  task_id: string;
  session_id: string;
  flow_id: string;
  flow_name: string;
  level: "project" | "personal";
  path: string;
  request: string;
  purpose: "new" | "change";
  before: string | null;
  written_at: Date | null;
  created_at: Date;
  kind: "flow" | "tool";
  repo_id: string | null;
}

export const FLOW_CONVERSATION_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  flow_id: { kind: "text", nullable: false, optional: false },
  flow_name: { kind: "text", nullable: false, optional: false },
  level: { kind: "text", nullable: false, optional: false },
  path: { kind: "text", nullable: false, optional: false },
  request: { kind: "text", nullable: false, optional: false },
  purpose: { kind: "text", nullable: false, optional: false },
  before: { kind: "text", nullable: true, optional: true },
  written_at: { kind: "timestamp", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  repo_id: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<FlowConversationTable>;
