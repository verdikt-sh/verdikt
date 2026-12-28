import type { TableColumns } from "@repo/db/table-columns/table-columns";
import type { Generated } from "kysely";

export interface CostPlaceTable {
  id: Generated<number>;
  key: string;
  org_id: string;
  member_id: string;
  task_id: string;
  session_id: string;
  run_id: string | null;
  step_seq: number | null;
  attempt: number | null;
  flow: string | null;
  flow_personal: boolean;
  step: string | null;
  skill: string | null;
  skill_personal: boolean;
  agent: string;
  model: string;
  received: Generated<boolean>;
}

export const COST_PLACE_COLUMNS = {
  id: { kind: "number", nullable: false, optional: true },
  key: { kind: "text", nullable: false, optional: false },
  org_id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: true, optional: true },
  step_seq: { kind: "number", nullable: true, optional: true },
  attempt: { kind: "number", nullable: true, optional: true },
  flow: { kind: "text", nullable: true, optional: true },
  flow_personal: { kind: "boolean", nullable: false, optional: false },
  step: { kind: "text", nullable: true, optional: true },
  skill: { kind: "text", nullable: true, optional: true },
  skill_personal: { kind: "boolean", nullable: false, optional: false },
  agent: { kind: "text", nullable: false, optional: false },
  model: { kind: "text", nullable: false, optional: false },
  received: { kind: "boolean", nullable: false, optional: true },
} as const satisfies TableColumns<CostPlaceTable>;
