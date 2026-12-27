import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SpaceAccountTable {
  space_id: string;
  provider: string;
  account_id: string | null;
}

export const SPACE_ACCOUNT_COLUMNS = {
  space_id: { kind: "text", nullable: false, optional: false },
  provider: { kind: "text", nullable: false, optional: false },
  account_id: { kind: "text", nullable: true, optional: true },
} as const satisfies TableColumns<SpaceAccountTable>;
