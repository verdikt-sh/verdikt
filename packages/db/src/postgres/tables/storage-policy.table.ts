import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface StoragePolicyTable {
  org_id: string;
  kind: string;
  keep: boolean;
  max_age_days: number | null;
  max_bytes: string | null;
  revision: number;
  updated_at: Date;
  updated_by: string | null;
  after_archive_days: Generated<number | null>;
  when_full: Generated<string>;
  pending_json: Generated<string | null>;
  pending_at: Generated<Date | null>;
  pending_by: Generated<string | null>;
}

export const STORAGE_POLICY_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  kind: { kind: "text", nullable: false, optional: false },
  keep: { kind: "boolean", nullable: false, optional: false },
  max_age_days: { kind: "number", nullable: true, optional: true },
  max_bytes: { kind: "text", nullable: true, optional: true },
  revision: { kind: "number", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
  updated_by: { kind: "text", nullable: true, optional: true },
  after_archive_days: { kind: "number", nullable: true, optional: true },
  when_full: { kind: "text", nullable: false, optional: true },
  pending_json: { kind: "text", nullable: true, optional: true },
  pending_at: { kind: "timestamp", nullable: true, optional: true },
  pending_by: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<StoragePolicyTable>;
