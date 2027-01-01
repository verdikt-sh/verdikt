import type {
  DeviceKind,
  MoveReason,
  PendingRemovals,
  StoredItem,
} from "@repo/sdk";

import { KIND_NAMES } from "~/features/settings/lib/device-kinds";
import { formatDaysAgo, formatLongDay } from "~/lib/date-format";
import { formatCounted, type Noun } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

export const ITEMS: Noun = { one: "item", other: "items" };

const HERE = `This ${THIS_DEVICE.noun}`;

const HOUR_MS = 3_600_000;

const ONLY_HERE = `Only ${THIS_DEVICE.device}`;

const REST_NOT_SENT = "The rest of the conversation is not sent yet";

const MOVE_REASONS: Record<MoveReason, string> = {
  open: "Its task is still open",
  personal: "Personal task, never sent",
  "agent-cannot-continue": "Codex cannot continue from the server yet",
  "sending-off": "Sending is off for this organization",
  "rest-off": REST_NOT_SENT,
  "not-kept-by-server": "The server does not keep it",
  "about-to-be-deleted": "The server is about to delete it",
  unreachable: "The server cannot be reached",
  "not-sent": "Not fully sent yet",
  "too-large": "Too large for the server",
  "rest-not-sent": REST_NOT_SENT,
  "copy-differs": "The server's copy is not the same as yours",
  "secret-forgotten":
    "It holds a secret Verdikt no longer knows, so it is not sent again",
  changed: "It changed during the check",
  "no-longer-asked": "Your choice changed as it was about to leave",
  "cannot-set-aside":
    "Its files cannot be moved. Check the rights of their folder",
};

const DOCUMENT_REASONS: Partial<Record<MoveReason, string>> = {
  "not-sent": "Archived before its documents were ever sent",
  "rest-not-sent": "Archived before all of its documents were sent",
};

export type RemovedFact = {
  title: string;
  detail: string;
  bytes: number;
};

export function moveReasonText(reason: MoveReason, kind: DeviceKind): string {
  return (
    (kind === "archived-documents" ? DOCUMENT_REASONS[reason] : null) ??
    MOVE_REASONS[reason]
  );
}

export function bytesOf(items: readonly { bytes: number }[]): number {
  return items.reduce((sum, { bytes }) => sum + bytes, 0);
}

export function comesBack({ comesBack: from }: StoredItem): boolean {
  return from !== "no";
}

export function removedFacts(items: readonly StoredItem[]): RemovedFact[] {
  const back = items.filter(comesBack);
  const rest = items.filter((item) => !comesBack(item));
  const ignored = rest.filter(
    ({ kind, where }) => kind === "ignored-files" && where !== "both",
  );
  const partly = rest.filter(({ where }) => where === "both");
  const lost = rest.filter(
    ({ kind, where }) => kind !== "ignored-files" && where !== "both",
  );
  const facts = [
    {
      held: back,
      title: "Can come back",
      detail: "From the server, or made again.",
    },
    {
      held: ignored,
      title: "Ignored by git",
      detail: "Dependencies and builds can be made again. Other files cannot.",
    },
    {
      held: partly,
      title: "Only part of it is on the server",
      detail: "The rest is gone for good.",
    },
    {
      held: lost,
      title: `Exists only on ${THIS_DEVICE.device}`,
      detail: "Gone for good.",
    },
  ];
  return facts
    .filter(({ held }) => held.length > 0)
    .map(({ held, title, detail }) => ({
      title,
      detail,
      bytes: bytesOf(held),
    }));
}

export function removalTimeText({
  leavesAt,
  runningLeftMs,
}: PendingRemovals["removals"][number]): string {
  if (runningLeftMs === null) {
    return `on ${formatLongDay(Date.parse(leavesAt))} or later`;
  }
  const hours = Math.ceil(runningLeftMs / HOUR_MS);
  return `once Verdikt has run ${formatCounted(hours, { one: "more hour", other: "more hours" })}`;
}

export function whereText(
  { where, kind, comesBack: from, leavesAt }: StoredItem,
  daysLeft: number | null,
): string {
  if (where === "server") {
    return daysLeft === null
      ? "Server"
      : `Server, deleted in ${formatCounted(daysLeft, { one: "day", other: "days" })}`;
  }
  if (leavesAt !== null) {
    const day = formatLongDay(Date.parse(leavesAt));
    return where === "both"
      ? `Leaves ${THIS_DEVICE.device} on ${day}`
      : `Deleted on ${day} or later`;
  }
  if (where === "both") {
    return from === "no" ? `${HERE}, part on server` : `${HERE} and server`;
  }
  if (kind === "ignored-files") {
    return `${ONLY_HERE}, ignored by git`;
  }
  return from === "rebuilt" ? `${HERE}, can be rebuilt` : ONLY_HERE;
}

export function taskText({ taskTitle, archivedAt }: StoredItem): string {
  if (taskTitle === null) {
    return "–";
  }
  return archivedAt === null ? taskTitle : `${taskTitle}, archived`;
}

export function kindText({ kind }: StoredItem): string {
  return KIND_NAMES[kind];
}

export function usedText({ lastUsedAt }: StoredItem, now: number): string {
  if (lastUsedAt === null) {
    return "–";
  }
  return formatDaysAgo(Date.parse(lastUsedAt), now);
}
