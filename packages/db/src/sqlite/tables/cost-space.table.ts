import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface CostSpaceTable {
  org_id: string;
  counted_since: Date;
}

export const COST_SPACE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  counted_since: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<CostSpaceTable>;
