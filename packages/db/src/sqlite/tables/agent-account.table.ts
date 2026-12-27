import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface AgentAccountTable {
  id: string;
  provider: string;
  email: string | null;
  plan: string | null;
  added_at: Date;
}

export const AGENT_ACCOUNT_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  provider: { kind: "text", nullable: false, optional: false },
  email: { kind: "text", nullable: true, optional: true },
  plan: { kind: "text", nullable: true, optional: true },
  added_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<AgentAccountTable>;
