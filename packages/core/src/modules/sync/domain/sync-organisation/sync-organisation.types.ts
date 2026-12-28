import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";

export const SYNC_STAGES = ["restamping", "uploading", "live"] as const;

export type SyncStage = (typeof SYNC_STAGES)[number];

export const SYNC_UPLOAD_PHASES = [
  "tasks",
  "labels",
  "label-names",
  "threads",
  "comments",
  "resolutions",
  "displayed",
  "markdown",
  "html",
  "image",
  "pdf",
  "other-file",
  "activities",
  "automations",
] as const;

export type SyncUploadPhase = (typeof SYNC_UPLOAD_PHASES)[number];

const DOCUMENT_PHASES: readonly SyncUploadPhase[] = [
  "markdown",
  "html",
  "image",
  "pdf",
  "other-file",
];

export function nextUploadPhase(
  phase: SyncUploadPhase,
): SyncUploadPhase | null {
  return SYNC_UPLOAD_PHASES[SYNC_UPLOAD_PHASES.indexOf(phase) + 1] ?? null;
}

export function receivesIn(phase: SyncUploadPhase): boolean {
  return (
    SYNC_UPLOAD_PHASES.indexOf(phase) >= SYNC_UPLOAD_PHASES.indexOf("displayed")
  );
}

export function sentIn(
  phase: SyncUploadPhase,
  counted: number,
): SyncUploadTotals {
  return {
    tasks: phase === "tasks" ? counted : 0,
    documents: DOCUMENT_PHASES.includes(phase) ? counted : 0,
  };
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

export interface SyncSeenEpoch {
  id: string;
  seq: number;
}

export const SYNC_RESEND_PHASES = ["queueing", "reading", "sending"] as const;

export type SyncResendPhase = (typeof SYNC_RESEND_PHASES)[number];

export interface SyncResendState {
  phase: SyncResendPhase;
  total: SyncUploadTotals;
}

export interface SyncResendHistory {
  inARow: number;
  startedAt: Date | null;
  owedAt: Date | null;
  endedAt: Date | null;
}

export interface SyncRollback {
  epoch: SyncSeenEpoch | null;
  lastMutationId: number | null;
  reached: number | null;
  at: Date;
}

export interface SyncUploadState extends SyncUploadPosition {
  since: Date | null;
  tasks: SyncCount;
  documents: SyncCount;
}

export interface SyncNumberedWrite {
  id: number;
  write: string;
}

export interface SyncUnansweredNumber {
  id: number;
  write: string | null;
}

export interface SyncPageUploaded {
  position: SyncUploadPosition;
  lastMutationId: number;
  sent: SyncUploadTotals;
  at: Date;
}

export function afterRow({
  id,
  updatedAt,
}: SyncRow): SyncUploadPosition["after"] {
  return { updatedAt: new Date(updatedAt), id };
}
