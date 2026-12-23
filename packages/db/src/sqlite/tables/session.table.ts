import type { TableColumns } from "@repo/db/table-columns/table-columns";

export const SESSION_STATES = ["on", "off"] as const;

export type SessionState = (typeof SESSION_STATES)[number];

export const SESSION_STATUSES = [
  "idle",
  "working",
  "unread",
  "needs-input",
  "failed",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface SessionTable {
  id: string;
  task_id: string;
  conversation_id: string;
  resumed_conversation_id: string | null;
  lane_id: string | null;
  title: string;
  prompt: string;
  state: SessionState;
  status: SessionStatus;
  marked_unread: boolean;
  started: boolean;
  model: string;
  effort: string;
  permission_mode: string;
  fast_mode: boolean;
  conversation_file: string | null;
  pending_prompt: string | null;
  step_instruction: string | null;
  step_index: number | null;
  step_env_json: string | null;
  agent: string | null;
  archived_at: Date | null;
  first_started_at: Date | null;
  last_active_at: Date;
  created_at: Date;
  updated_at: Date;
}

export const SESSION_COLUMNS = {
  id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  conversation_id: { kind: "text", nullable: false, optional: false },
  resumed_conversation_id: { kind: "text", nullable: true, optional: true },
  title: { kind: "text", nullable: false, optional: false },
  prompt: { kind: "text", nullable: false, optional: false },
  state: { kind: "text", nullable: false, optional: false },
  status: { kind: "text", nullable: false, optional: false },
  marked_unread: { kind: "boolean", nullable: false, optional: false },
  started: { kind: "boolean", nullable: false, optional: false },
  model: { kind: "text", nullable: false, optional: false },
  effort: { kind: "text", nullable: false, optional: false },
  permission_mode: { kind: "text", nullable: false, optional: false },
  fast_mode: { kind: "boolean", nullable: false, optional: false },
  conversation_file: { kind: "text", nullable: true, optional: true },
  pending_prompt: { kind: "text", nullable: true, optional: true },
  step_instruction: { kind: "text", nullable: true, optional: true },
  step_index: { kind: "number", nullable: true, optional: true },
  step_env_json: { kind: "text", nullable: true, optional: true },
  lane_id: { kind: "text", nullable: true, optional: true },
  agent: { kind: "text", nullable: true, optional: true },
  archived_at: { kind: "timestamp", nullable: true, optional: true },
  first_started_at: { kind: "timestamp", nullable: true, optional: true },
  last_active_at: { kind: "timestamp", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SessionTable>;
