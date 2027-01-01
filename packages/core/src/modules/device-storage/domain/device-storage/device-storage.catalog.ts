export const DEVICE_KINDS = [
  "ignored-files",
  "worktrees",
  "run-code",
  "conversations",
  "archived-documents",
  "uncommitted-files",
  "member-documents",
  "member-rows",
  "session-events",
  "scripts",
  "costs",
  "load",
  "usage",
  "backups",
  "caches",
  "database",
  "accounts",
  "logs",
] as const;

export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const DEVICE_FAMILIES = ["tasks", "members", "history", "app"] as const;

export type DeviceFamily = (typeof DEVICE_FAMILIES)[number];

export const FAMILY_OF = {
  "ignored-files": "tasks",
  worktrees: "tasks",
  "run-code": "tasks",
  conversations: "tasks",
  "archived-documents": "tasks",
  "uncommitted-files": "tasks",
  "member-documents": "members",
  "member-rows": "members",
  "session-events": "history",
  scripts: "history",
  costs: "history",
  load: "history",
  usage: "history",
  backups: "app",
  caches: "app",
  database: "app",
  accounts: "app",
  logs: "app",
} as const satisfies Record<DeviceKind, DeviceFamily>;

export const MEASURE_STEPS = ["files", "tables", "walks"] as const;

export type MeasureStep = (typeof MEASURE_STEPS)[number];

export const MEASURED_IN = {
  "ignored-files": "walks",
  worktrees: "walks",
  "run-code": "walks",
  conversations: "files",
  "archived-documents": "files",
  "uncommitted-files": "walks",
  "member-documents": "files",
  "member-rows": "tables",
  "session-events": "tables",
  scripts: "tables",
  costs: "tables",
  load: "tables",
  usage: "files",
  backups: "files",
  caches: "files",
  database: "tables",
  accounts: "files",
  logs: "files",
} as const satisfies Record<DeviceKind, MeasureStep>;

export const DEFAULT_SCOPE = "default";

export const PERSONAL_SCOPE = "personal";

export type StorageScope = string;

export function scopeOf(orgId: string | null): StorageScope {
  return orgId ?? PERSONAL_SCOPE;
}
