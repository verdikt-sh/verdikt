import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface ClaudeAccountTable {
  id: string;
  name: string;
  email: string | null;
  plan: string | null;
  added_at: Date;
}

export const CLAUDE_ACCOUNT_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  email: { kind: "text", nullable: true, optional: true },
  plan: { kind: "text", nullable: true, optional: true },
  added_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<ClaudeAccountTable>;
