import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SessionAccountChoiceTable {
  session_id: string;
  task_id: string;
  space_id: string;
  account_id: string;
  state: string;
}

export const SESSION_ACCOUNT_COLUMNS = {
  session_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  space_id: { kind: "text", nullable: false, optional: false },
  account_id: { kind: "text", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<SessionAccountChoiceTable>;
