import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface TaskLabelOutboxTable {
  org_id: string;
  task_id: string;
  key: string;
  member_id: string;
  revision: number;
  changed_at: Date;
}

export const TASK_LABEL_OUTBOX_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  task_id: { kind: "text", nullable: false, optional: false },
  key: { kind: "text", nullable: false, optional: false },
  member_id: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
  changed_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<TaskLabelOutboxTable>;

export interface KnownLabelNameOutboxTable {
  org_id: string;
  name_id: string;
  revision: number;
}

export const KNOWN_LABEL_NAME_OUTBOX_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
  name_id: { kind: "text", nullable: false, optional: false },
  revision: { kind: "number", nullable: false, optional: false },
} as const satisfies TableColumns<KnownLabelNameOutboxTable>;

export interface LabelOutboxTargetTable {
  org_id: string;
}

export const LABEL_OUTBOX_TARGET_COLUMNS = {
  org_id: { kind: "text", nullable: false, optional: false },
} as const satisfies TableColumns<LabelOutboxTargetTable>;
