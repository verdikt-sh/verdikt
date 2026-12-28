import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface KnownLabelNameTable {
  id: string;
  org_id: string;
  key: string;
  value: string | null;
  to_key: string | null;
  to_value: string | null;
  hidden_before: Date | null;
  set_by: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

export const KNOWN_LABEL_NAME_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  key: { kind: "text", nullable: false, optional: false },
  value: { kind: "text", nullable: true, optional: true },
  to_key: { kind: "text", nullable: true, optional: true },
  to_value: { kind: "text", nullable: true, optional: true },
  hidden_before: { kind: "timestamp", nullable: true, optional: true },
  set_by: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  deleted_at: { kind: "timestamp", nullable: true, optional: true },
} as const satisfies TableColumns<KnownLabelNameTable>;
