import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface AutomationTable {
  id: string;
  org_id: string;
  owner: string;
  name: string;
  flow_level: string;
  flow_name: string;
  repo_id: string | null;
  repo_name: string;
  repo_remote: string | null;
  launch_text: string | null;
  inputs: string;
  agent: string | null;
  cron: string;
  trigger: string | null;
  enabled: boolean;
  device_id: string | null;
  take_overs: Generated<number>;
  checked_until: Date;
  paused_reason: string | null;
  paused_inputs: string | null;
  paused_problem: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export const AUTOMATION_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  flow_level: { kind: "text", nullable: false, optional: false },
  flow_name: { kind: "text", nullable: false, optional: false },
  repo_id: { kind: "text", nullable: true, optional: true },
  repo_name: { kind: "text", nullable: false, optional: false },
  repo_remote: { kind: "text", nullable: true, optional: true },
  launch_text: { kind: "text", nullable: true, optional: true },
  inputs: { kind: "text", nullable: false, optional: false },
  agent: { kind: "text", nullable: true, optional: true },
  cron: { kind: "text", nullable: false, optional: false },
  trigger: { kind: "text", nullable: true, optional: true },
  enabled: { kind: "boolean", nullable: false, optional: false },
  device_id: { kind: "text", nullable: true, optional: true },
  take_overs: { kind: "number", nullable: false, optional: true },
  checked_until: { kind: "timestamp", nullable: false, optional: false },
  paused_reason: { kind: "text", nullable: true, optional: true },
  paused_inputs: { kind: "text", nullable: true, optional: true },
  paused_problem: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  deleted_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<AutomationTable>;
