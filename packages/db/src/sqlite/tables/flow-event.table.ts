import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const FLOW_EVENT_TYPES = [
  "step-start",
  "step-output",
  "step-result",
  "suspended",
  "resumed",
  "finish",
  "budget-reached",
] as const;

export type FlowEventType = (typeof FLOW_EVENT_TYPES)[number];

export interface FlowEventTable {
  id: string;
  run_id: string;
  seq: number | null;
  type: FlowEventType;
  payload_json: string;
  created_at: Date;
}

export const FLOW_EVENT_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  run_id: { kind: "text", nullable: false, optional: false },
  seq: { kind: "number", nullable: true, optional: true },
  type: { kind: "text", nullable: false, optional: false },
  payload_json: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<FlowEventTable>;
