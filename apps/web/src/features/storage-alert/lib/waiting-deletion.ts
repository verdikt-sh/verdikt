import type { InsightsStorageStatus, MoveStatuses } from "@repo/sdk";

import { formatLongDay } from "~/lib/date-format";
import { formatCounted, formatStoredBytes } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import type { OnlyOnServer } from "~/lib/only-on-server";
import { THIS_DEVICE } from "~/lib/secret-place";
import { kindName } from "~/lib/stored-kinds";

export type WaitingDeletion = InsightsStorageStatus["pending"][number];

export type MovedKind = MoveStatuses["moves"][number]["kind"];

const TAKES = new Map<string, readonly MovedKind[]>([
  ["conversations", ["conversations"]],
  ["documents", ["archived-documents"]],
  ["total", ["conversations", "archived-documents"]],
]);

export function firstToCome(
  waiting: readonly WaitingDeletion[],
): WaitingDeletion | null {
  return (
    waiting.toSorted(
      (one, other) =>
        Date.parse(one.effectiveAt) - Date.parse(other.effectiveAt),
    )[0] ?? null
  );
}

export function movedKindsOf({
  subject,
}: Pick<WaitingDeletion, "subject">): readonly MovedKind[] {
  return TAKES.get(subject) ?? [];
}

export function deletionText(
  { subject, bytes, effectiveAt }: WaitingDeletion,
  { organisation, own }: { organisation: string; own: OnlyOnServer | null },
): { title: string; detail: string } {
  const size = formatStoredBytes(bytes);
  return {
    title: messageOf("STORAGE.DELETION_WAITS", {
      organisation,
      what:
        subject === "total"
          ? `the oldest ${size} it keeps`
          : `${size} of ${kindName(subject).toLowerCase()}`,
      day: formatLongDay(Date.parse(effectiveAt)),
    }).text,
    detail:
      own === null
        ? messageOf("STORAGE.DELETION_LEAVES_DEVICE", {
            device: THIS_DEVICE.device,
          }).text
        : messageOf("STORAGE.DELETION_MAY_TAKE_YOURS", {
            items: formatCounted(own.count, { one: "item", other: "items" }),
            size: formatStoredBytes(own.bytes),
            verb: own.count === 1 ? "is" : "are",
            them: own.count === 1 ? "it" : "them",
          }).text,
  };
}
