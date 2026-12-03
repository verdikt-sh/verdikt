import type { SyncAnnouncement } from "@repo/sdk";

import { formatCount } from "~/lib/number-format";

const PLURAL = new Intl.PluralRules("en");

type Noun = { one: string; other: string };

const TASK: Noun = { one: "task", other: "tasks" };

const DOCUMENT: Noun = { one: "document", other: "documents" };

const COMMENT: Noun = { one: "comment", other: "comments" };

const CHANGE_WAITS: Noun = {
  one: "change waits on this device and goes up",
  other: "changes wait on this device and go up",
};

const STAYS =
  "Your conversations are copied to the server unless its administrator turned that off. Verdikt shows them to no other member; they hold what your agents read and ran. No other code or terminal output leaves this device.";

function counted(count: number, noun: Noun): string {
  return `${formatCount(count)} ${PLURAL.select(count) === "one" ? noun.one : noun.other}`;
}

export function formatTasks(count: number): string {
  return counted(count, TASK);
}

export function formatDocuments(count: number): string {
  return counted(count, DOCUMENT);
}

export function formatChangesWaiting(count: number, until: string): string {
  return `${counted(count, CHANGE_WAITS)} ${until}`;
}

function shared(counts: SyncAnnouncement | null): string {
  if (counts === null) {
    return "Your tasks, their documents and comments go to the server and become";
  }
  if (counts.tasks === 0) {
    return "What you make from now on goes to the server and becomes";
  }
  const their = PLURAL.select(counts.tasks) === "one" ? "its" : "their";
  return `Your ${formatTasks(counts.tasks)}, ${their} ${formatDocuments(counts.documents)} and ${counted(counts.comments, COMMENT)} go to the server and become`;
}

export function formatSyncAnnouncement(
  counts: SyncAnnouncement | null,
  organisation: string,
): string {
  return `${shared(counts)} visible to everyone in ${organisation}. ${STAYS}`;
}
