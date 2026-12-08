import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LoadHourTable {
  hour: Date;
  subject: string;
  subject_id: string;
  part: string;
  minutes: number;
  cpu_median: number;
  cpu_peak: number;
  memory_median: number;
  memory_peak: number;
}

export const LOAD_HOUR_COLUMNS = {
  hour: { kind: "timestamp", nullable: false, optional: false },
  subject: { kind: "text", nullable: false, optional: false },
  subject_id: { kind: "text", nullable: false, optional: false },
  part: { kind: "text", nullable: false, optional: false },
  minutes: { kind: "number", nullable: false, optional: false },
  cpu_median: { kind: "number", nullable: false, optional: false },
  cpu_peak: { kind: "number", nullable: false, optional: false },
  memory_median: { kind: "number", nullable: false, optional: false },
  memory_peak: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<LoadHourTable>;
