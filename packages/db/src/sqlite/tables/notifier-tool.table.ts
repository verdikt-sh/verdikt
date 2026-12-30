import type { TableColumns } from "@repo/db/table-columns/table-columns";

export interface NotifierToolTable {
  name: string;
  sends: "always" | "away";
  answers: boolean;
  replies: boolean;
  muted_repos: string;
  events: string;
  created_at: Date;
  updated_at: Date;
}

export const NOTIFIER_TOOL_COLUMNS = {
  name: { kind: "text", nullable: false, optional: false },
  sends: { kind: "text", nullable: false, optional: false },
  answers: { kind: "boolean", nullable: false, optional: false },
  replies: { kind: "boolean", nullable: false, optional: false },
  muted_repos: { kind: "text", nullable: false, optional: false },
  events: { kind: "text", nullable: false, optional: false },
  created_at: { kind: "timestamp", nullable: false, optional: false },
  updated_at: { kind: "timestamp", nullable: false, optional: false },
} as const satisfies TableColumns<NotifierToolTable>;
