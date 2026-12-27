import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface LeftOutToolTable {
  task_id: string;
  tool: string;
}

export const LEFT_OUT_TOOL_COLUMNS = {
  task_id: { kind: "text", nullable: false, optional: false },
  tool: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<LeftOutToolTable>;
