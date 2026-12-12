import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SkillUseTable {
  org_id: string;
  id: string;
  member_id: string;
  at: Date;
  skill: string;
  level: string;
  caller: string;
  flow: string | null;
  flow_level: string | null;
  flow_run: string | null;
  flow_step: number | null;
  flow_steps: number | null;
  repo: string | null;
  task_id: string;
  session_id: string;
  conversation_id: string | null;
  model: string | null;
  effort: string | null;
  created_at: Date;
}

export const SKILL_USE_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  id: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  at: { kind: "timestamp", nullable: false, optional: false },
  skill: { kind: "text", nullable: false, optional: false },
  level: { kind: "text", nullable: false, optional: false },
  caller: { kind: "text", nullable: false, optional: false },
  flow: { kind: "text", nullable: true, optional: true },
  flow_level: { kind: "text", nullable: true, optional: true },
  flow_run: { kind: "text", nullable: true, optional: true },
  flow_step: { kind: "number", nullable: true, optional: true },
  flow_steps: { kind: "number", nullable: true, optional: true },
  repo: { kind: "text", nullable: true, optional: true },
  task_id: { kind: "text", nullable: false, optional: false },
  session_id: { kind: "text", nullable: false, optional: false },
  conversation_id: { kind: "text", nullable: true, optional: true },
  model: { kind: "text", nullable: true, optional: true },
  effort: { kind: "text", nullable: true, optional: true },
  created_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SkillUseTable>;
