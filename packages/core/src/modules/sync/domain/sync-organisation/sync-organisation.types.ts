import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";

export const SYNC_STAGES = ["restamping", "uploading", "live"] as const;

export type SyncStage = (typeof SYNC_STAGES)[number];

export const SYNC_UPLOAD_PHASES = [
  "tasks",
  "threads",
  "comments",
  "resolutions",
  "displayed",
  "markdown",
  "html",
] as const;

export type SyncUploadPhase = (typeof SYNC_UPLOAD_PHASES)[number];

export function nextUploadPhase(
  phase: SyncUploadPhase,
): SyncUploadPhase | null {
  return SYNC_UPLOAD_PHASES[SYNC_UPLOAD_PHASES.indexOf(phase) + 1] ?? null;
}

export interface SyncUploadAfter {
  updatedAt: Date;
  id: string;
}

export interface SyncUploadPosition {
  phase: SyncUploadPhase;
  after: SyncUploadAfter | null;
}

export interface SyncCount {
  sent: number;
  total: number;
}

export interface SyncUploadTotals {
  tasks: number;
  documents: number;
}

export interface SyncUploadState extends SyncUploadPosition {
  since: Date | null;
  tasks: SyncCount;
  documents: SyncCount;
}

export interface SyncPageUploaded {
  position: SyncUploadPosition;
  lastMutationId: number;
  sent: SyncUploadTotals;
  at: Date;
}

export function sentIn(
  phase: SyncUploadPhase,
  counted: number,
): SyncUploadTotals {
  return {
    tasks: phase === "tasks" ? counted : 0,
    documents: phase === "markdown" || phase === "html" ? counted : 0,
  };
}

export function afterRow({
  id,
  updatedAt,
}: SyncRow): SyncUploadPosition["after"] {
  return { updatedAt: new Date(updatedAt), id };
}
