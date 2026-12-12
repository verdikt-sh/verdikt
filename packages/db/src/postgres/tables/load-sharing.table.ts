import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LoadSharingTable {
  device_id: string;
  member_id: string;
  shares: boolean;
  updated_at: Date;
}

export const LOAD_SHARING_COLUMNS = {
  device_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  shares: { kind: "boolean", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<LoadSharingTable>;
