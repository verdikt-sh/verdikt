import type { SyncStatus } from "@repo/sdk";

import { formatCounted, type Noun } from "~/lib/format";

const TASK: Noun = { one: "task", other: "tasks" };

const DOCUMENT: Noun = { one: "document", other: "documents" };

const CHANGE: Noun = { one: "change", other: "changes" };

const CHANGE_WAITS: Noun = {
  one: "change waits on this device and goes up",
  other: "changes wait on this device and go up",
};

export function waitingHere(status: SyncStatus): number {
  return status.state === "offline" || status.state === "paused"
    ? status.waiting
    : 0;
}

export function formatTasks(count: number): string {
  return formatCounted(count, TASK);
}

export function formatDocuments(count: number): string {
  return formatCounted(count, DOCUMENT);
}

export function formatChanges(count: number): string {
  return formatCounted(count, CHANGE);
}

export function formatChangesWaiting(count: number, until: string): string {
  return `${formatCounted(count, CHANGE_WAITS)} ${until}`;
}
