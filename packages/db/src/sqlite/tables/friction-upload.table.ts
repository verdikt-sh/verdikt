import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface FrictionUploadTable {
  id: string;
  org_id: string;
  owner: string;
  offset: number;
  created_at: Date;
  updated_at: Date;
}

export const FRICTION_UPLOAD_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  owner: { kind: "text", nullable: false, optional: false },
  offset: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FrictionUploadTable>;
