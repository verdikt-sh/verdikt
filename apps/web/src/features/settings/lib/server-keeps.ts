import type { ServerKeeps, StoredItem } from "@repo/sdk";

import { DAY_MS, formatLongDay } from "~/lib/date-format";
import { formatDays, formatStoredBytes } from "~/lib/format";
import { THIS_DEVICE } from "~/lib/secret-place";

export type ServerKeepsKind = ServerKeeps["kind"];

function capOf({
  whenFull,
  maxBytes,
  hasTotalLimit,
}: ServerKeeps): string | null {
  if (whenFull !== "delete") {
    return null;
  }
  if (maxBytes !== null) {
    return `they pass ${formatStoredBytes(maxBytes)}`;
  }
  return hasTotalLimit ? "its server is full" : null;
}

function agesOf({ days, daysAfterArchive }: ServerKeeps): string[] {
  return [
    ...(days === null ? [] : [`after ${formatDays(days)}`]),
    ...(daysAfterArchive === null
      ? []
      : [`${formatDays(daysAfterArchive)} after archive`]),
  ];
}

export function serverKeepsText({
  name,
  what,
  keeps,
}: {
  name: string;
  what: ServerKeepsKind;
  keeps: readonly ServerKeeps[] | null;
}): string {
  const rule = keeps?.find(({ kind }) => kind === what);
  if (rule === undefined) {
    return `What ${name} keeps is not known on ${THIS_DEVICE.device} yet.`;
  }
  const subject =
    rule.startsAt === null
      ? name
      : `From ${formatLongDay(Date.parse(rule.startsAt))}, ${name}`;
  if (!rule.isKept) {
    return `${subject} does not keep ${what}.`;
  }
  const cap = capOf(rule);
  const ages = agesOf(rule);
  if (ages.length === 0) {
    return cap === null
      ? `${subject} keeps ${what} with no time limit.`
      : `${subject} deletes the oldest ${what} once ${cap}.`;
  }
  const sooner = cap === null ? "" : `, or sooner if ${cap}`;
  return `${subject} deletes ${what} ${ages.join(" or ")}${sooner}.`;
}

export function daysLeftOnServer(
  { where, kind, archivedAt }: StoredItem,
  { keeps, now }: { keeps: readonly ServerKeeps[] | null; now: number },
): number | null {
  if (where !== "server" || archivedAt === null) {
    return null;
  }
  const what = kind === "conversations" ? "conversations" : "documents";
  const rule = keeps?.find((known) => known.kind === what);
  const days = rule?.daysAfterArchive ?? null;
  if (!rule?.isKept || rule.days !== null || days === null) {
    return null;
  }
  const deletedAt = Date.parse(archivedAt) + days * DAY_MS;
  const startsAt = rule.startsAt === null ? now : Date.parse(rule.startsAt);
  return Math.max(0, Math.ceil((Math.max(deletedAt, startsAt) - now) / DAY_MS));
}
