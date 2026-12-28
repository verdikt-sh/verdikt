export interface SyncSent {
  sent: number;
  total: number;
}

export interface SyncUpload {
  again: boolean;
  tasks: SyncSent;
  documents: SyncSent;
}

export interface SyncLinkFacts {
  connected: boolean;
  link: "reachable" | "unreachable";
  compatible: boolean;
}

export interface SyncUnsent {
  count: number;
  waiting: number;
  version: number;
  trouble: boolean;
}

export interface SyncRestored {
  orgId: string;
  at: string;
}

export interface UnsentElsewhere {
  orgId: string;
  count: number;
}

export interface SyncProgress {
  upload: SyncUpload | null;
  waiting: number;
  pending: boolean;
  behind: boolean;
  live: boolean;
  lastSyncedAt: string | null;
  unsent: SyncUnsent;
  unsentElsewhere: UnsentElsewhere[];
  restored: SyncRestored | null;
}

export type SyncFacts = SyncLinkFacts & SyncProgress;

export type SyncStatus =
  | { state: "solo" }
  | {
      state: "uploading";
      again: boolean;
      tasks: SyncSent;
      documents: SyncSent;
      percent: number;
    }
  | { state: "syncing" }
  | { state: "synced" }
  | { state: "offline"; waiting: number; lastSyncedAt: string | null }
  | { state: "paused"; waiting: number };
