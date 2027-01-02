import {
  SYNCED_TABLE_COLUMNS,
  type SyncedTable,
} from "@repo/db/synced-table/synced-table";
import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface AutomationCopyTable extends SyncedTable {
  name: string;
  flow_level: string;
  flow_name: string;
  repo_name: string;
  repo_remote: string | null;
  launch_text: string | null;
  inputs: string;
  agent: string | null;
  cron: string;
  trigger: string | null;
  enabled: boolean;
  device_id: string;
  take_overs: number;
}

export const AUTOMATION_COPY_COLUMNS = {
  ...SYNCED_TABLE_COLUMNS,
  name: { kind: "text", nullable: false, optional: false },
  flow_level: { kind: "text", nullable: false, optional: false },
  flow_name: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: false, optional: false },
  repo_remote: { kind: "text", nullable: true, optional: true },
  launch_text: { kind: "text", nullable: true, optional: true },
  inputs: { kind: "text", nullable: false, optional: false },
  agent: { kind: "text", nullable: true, optional: true },
  cron: { kind: "text", nullable: false, optional: false },
  trigger: { kind: "text", nullable: true, optional: true },
  enabled: { kind: "boolean", nullable: false, optional: false },
  device_id: { kind: "text", nullable: false, optional: false },
  take_overs: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<AutomationCopyTable>;
