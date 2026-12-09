import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberLoadHourTable {
  member_id: string;
  device_id: string;
  hour: Date;
  subject: string;
  subject_key: string;
  part: string;
  repo_name: string | null;
  repo_remote: string | null;
  task_id: string | null;
  cpu_median: number;
  cpu_peak: number;
  memory_median: string;
  memory_peak: string;
  minutes: number;
  versions_json: string;
  commits_json: string;
  skills_json: string;
  flows_json: string;
  machine_chip: string;
  machine_cores: number;
  machine_memory: string;
  os: string;
  os_version: string;
  created_at: Date;
}

export const MEMBER_LOAD_HOUR_COLUMNS = {
  member_id: { kind: "text", nullable: false, optional: false },
  device_id: { kind: "text", nullable: false, optional: false },
  hour: { kind: "timestamp", nullable: false, optional: false },
  subject: { kind: "text", nullable: false, optional: false },
  subject_key: { kind: "text", nullable: false, optional: false },
  part: { kind: "text", nullable: false, optional: false },
  repo_name: { kind: "text", nullable: true, optional: true },
  repo_remote: { kind: "text", nullable: true, optional: true },
  task_id: { kind: "text", nullable: true, optional: true },
  cpu_median: { kind: "number", nullable: false, optional: false },
  cpu_peak: { kind: "number", nullable: false, optional: false },
  memory_median: { kind: "text", nullable: false, optional: false },
  memory_peak: { kind: "text", nullable: false, optional: false },
  minutes: { kind: "number", nullable: false, optional: false },
  versions_json: { kind: "text", nullable: false, optional: false },
  commits_json: { kind: "text", nullable: false, optional: false },
  skills_json: { kind: "text", nullable: false, optional: false },
  flows_json: { kind: "text", nullable: false, optional: false },
  machine_chip: { kind: "text", nullable: false, optional: false },
  machine_cores: { kind: "number", nullable: false, optional: false },
  machine_memory: { kind: "text", nullable: false, optional: false },
  os: { kind: "text", nullable: false, optional: false },
  os_version: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<MemberLoadHourTable>;
