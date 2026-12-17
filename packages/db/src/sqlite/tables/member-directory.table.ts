import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface MemberDirectoryTable {
  org_id: string;
  member_id: string;
  name: string;
  listed: boolean;
  refreshed_at: Date;
  email: string | null;
}

export const MEMBER_DIRECTORY_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  name: { kind: "text", nullable: false, optional: false },
  listed: { kind: "boolean", nullable: false, optional: false },
  refreshed_at: { kind: "timestamp", nullable: false, optional: false },
  email: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<MemberDirectoryTable>;
