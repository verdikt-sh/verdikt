import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface SkillUseUploadTable {
  org_id: string;
  offset: number;
  created_at: Date;
  updated_at: Date;
}

export const SKILL_USE_UPLOAD_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  offset: { kind: "number", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<SkillUseUploadTable>;
