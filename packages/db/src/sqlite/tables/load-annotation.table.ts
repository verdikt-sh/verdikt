import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LoadAnnotationTable {
  id: string;
  at: Date;
  task_id: string | null;
  kind: string;
  value: string;
}

export const LOAD_ANNOTATION_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  at: { kind: "timestamp", nullable: false, optional: false },
  task_id: { kind: "text", nullable: true, optional: true },
  kind: { kind: "text", nullable: false, optional: false },
  value: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<LoadAnnotationTable>;
