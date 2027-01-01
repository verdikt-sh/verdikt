import type { DataPathName } from "@repo/core/libs/paths/data-path";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";

export const APP_KINDS = [
  "usage",
  "backups",
  "caches",
  "database",
  "accounts",
  "logs",
] as const satisfies readonly DeviceKind[];

export type AppKind = (typeof APP_KINDS)[number];

export type DataPathUse =
  | { kind: AppKind }
  | { countedBy: Exclude<DeviceKind, AppKind> };

export const DATA_PATH_USES = {
  Cache: { kind: "caches" },
  "Code Cache": { kind: "caches" },
  DawnGraphiteCache: { kind: "caches" },
  DawnWebGPUCache: { kind: "caches" },
  GPUCache: { kind: "caches" },
  GPUPersistentCache: { kind: "caches" },
  GraphiteDawnCache: { kind: "caches" },
  "agent-plugin": { kind: "database" },
  "app.db": { kind: "database" },
  "archived-documents": { countedBy: "archived-documents" },
  "archived-documents-leaving": { kind: "database" },
  "boot-config.json": { kind: "database" },
  "claude-accounts": { kind: "accounts" },
  "claude-conversations": { kind: "accounts" },
  "claude-models.json": { kind: "database" },
  "codex-accounts": { kind: "accounts" },
  "codex-conversations": { kind: "accounts" },
  "codex-home": { kind: "accounts" },
  "codex-print": { kind: "database" },
  "codex-sessions": { kind: "database" },
  command: { kind: "database" },
  "command-mailbox": { kind: "database" },
  "compile-cache": { kind: "caches" },
  conversations: { countedBy: "conversations" },
  "conversations-leaving": { kind: "database" },
  "conversations-to-send": { kind: "database" },
  "downloaded-conversations": { countedBy: "conversations" },
  "frictions.jsonl": { kind: "usage" },
  "grok-accounts": { kind: "accounts" },
  "grok-conversations": { kind: "accounts" },
  "grok-plugin": { kind: "database" },
  "grok-print": { kind: "database" },
  logs: { kind: "logs" },
  "member-documents": { countedBy: "member-documents" },
  "organisation-plugins": { kind: "database" },
  "processes.json": { kind: "database" },
  "run-skills": { kind: "database" },
  "secrets.json": { kind: "accounts" },
  "shared-documents": { countedBy: "member-documents" },
  "skill-uses.jsonl": { kind: "usage" },
  "skill-versions": { kind: "database" },
  workflows: { kind: "database" },
} as const satisfies Record<DataPathName, DataPathUse>;
