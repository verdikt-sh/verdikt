import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FrictionTable {
  member_id: string;
  id: string;
  org_id: string;
  task_id: string;
  session_id: string;
  repo_name: string;
  repo_remote: string | null;
  sentence: string;
  model: string | null;
  claude_code_version: string | null;
  agent: string | null;
  agent_version: string | null;
  reported_at: Date;
  received_at: Date;
}

export const FRICTION_COLUMNS = {
  member_id: { kind: "text", nullable: false, optional: false },
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: false, optional: false },
  repo_remote: { kind: "text", nullable: true, optional: true },
  sentence: { kind: "text", nullable: false, optional: false },
  model: { kind: "text", nullable: true, optional: true },
  claude_code_version: { kind: "text", nullable: true, optional: true },
  agent: { kind: "text", nullable: true, optional: true },
  agent_version: { kind: "text", nullable: true, optional: true },
  reported_at: { kind: "timestamp", nullable: false, optional: false },
  received_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FrictionTable>;
