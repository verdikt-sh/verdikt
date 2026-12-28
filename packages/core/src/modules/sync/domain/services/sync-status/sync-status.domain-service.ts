import { Injectable } from "@nestjs/common";
import type {
  SyncFacts,
  SyncStatus,
  SyncUpload,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";

const LAST_PERCENT_BEFORE_DONE = 99;

function uploadingOf(upload: SyncUpload | null): SyncStatus | null {
  if (upload === null) {
    return null;
  }
  const { again, tasks, documents } = upload;
  const sent = tasks.sent + documents.sent;
  const total = tasks.total + documents.total;
  const percent = total === 0 ? 0 : Math.floor((sent / total) * 100);
  return {
    state: "uploading",
    again,
    tasks,
    documents,
    percent: Math.min(LAST_PERCENT_BEFORE_DONE, percent),
  };
}

@Injectable()
export class SyncStatusDomainService {
  public statusOf(facts: SyncFacts): SyncStatus {
    if (!facts.connected) {
      return { state: "solo" };
    }
    if (facts.link === "unreachable") {
      return {
        state: "offline",
        waiting: facts.waiting,
        lastSyncedAt: facts.lastSyncedAt,
      };
    }
    if (!facts.compatible) {
      return { state: "paused", waiting: facts.waiting };
    }
    const uploading = uploadingOf(facts.upload);
    if (uploading !== null) {
      return uploading;
    }
    return facts.pending || facts.behind
      ? { state: "syncing" }
      : { state: "synced" };
  }
}
