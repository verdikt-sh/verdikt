import type { MemberDocument, MemberDocumentCopyState } from "@repo/sdk";

import { filesOf, type VersionedDocument } from "~/lib/document-versions";
import { formatStoredBytes } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

export type DocumentStay = {
  state: "loading" | "away" | "here";
  text: string;
  size: string;
};

export type Pinning = "none" | "some" | "all";

export const NO_STAYS: ReadonlyMap<string, DocumentStay> = new Map();

type Staying = Pick<MemberDocumentCopyState, "keptUntil" | "isPinned">;

type Kept = { path: string; size: number; keeping: MemberDocumentCopyState };

const DAY_MS = 24 * 60 * 60 * 1000;

const DAYS = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "day",
  unitDisplay: "long",
});

export function stayText({ keptUntil, isPinned }: Staying, now: Date): string {
  const { device } = THIS_DEVICE;
  if (isPinned) {
    return messageOf("MEMBER_DOCUMENTS.PINNED", { device }).text;
  }
  if (keptUntil === null) {
    return messageOf("MEMBER_DOCUMENTS.KEPT", { device }).text;
  }
  const until = new Date(keptUntil);
  if (until <= now || until.toDateString() === now.toDateString()) {
    return messageOf("MEMBER_DOCUMENTS.HERE_TODAY").text;
  }
  const days = Math.round((until.getTime() - now.getTime()) / DAY_MS);
  return days <= 1
    ? messageOf("MEMBER_DOCUMENTS.HERE_TOMORROW").text
    : messageOf("MEMBER_DOCUMENTS.HERE_FOR", { days: DAYS.format(days) }).text;
}

function keptAmong(documents: readonly MemberDocument[]): Kept[] {
  return documents.flatMap(({ path, size, keeping }) =>
    keeping === null ? [] : [{ path, size, keeping }],
  );
}

function soonest(documents: readonly Kept[]): string | null {
  const [first = null] = documents
    .flatMap(({ keeping }) => keeping.keptUntil ?? [])
    .toSorted((one, other) => Date.parse(one) - Date.parse(other));
  return first;
}

function stayOf(documents: readonly Kept[], now: Date): DocumentStay {
  const size = formatStoredBytes(
    documents.reduce((total, document) => total + document.size, 0),
  );
  if (documents.some(({ keeping }) => keeping.isLoading)) {
    return {
      state: "loading",
      text: `${messageOf("MEMBER_DOCUMENTS.DOWNLOADING").text}…`,
      size,
    };
  }
  if (documents.some(({ keeping }) => keeping.isAway)) {
    return {
      state: "away",
      text: messageOf("MEMBER_DOCUMENTS.ON_SERVER").text,
      size,
    };
  }
  const isPinned = documents.every(({ keeping }) => keeping.isPinned);
  return {
    state: "here",
    text: stayText({ keptUntil: soonest(documents), isPinned }, now),
    size,
  };
}

export function staysOf(
  shown: readonly VersionedDocument[],
  { documents, now }: { documents: readonly MemberDocument[]; now: Date },
): ReadonlyMap<string, DocumentStay> {
  const byPath = new Map(
    keptAmong(documents).map((document) => [document.path, document]),
  );
  return new Map(
    shown.flatMap((document): [string, DocumentStay][] => {
      const files = filesOf(document).flatMap((path) => byPath.get(path) ?? []);
      return files.length === 0
        ? []
        : [[document.front.path, stayOf(files, now)]];
    }),
  );
}

export function anyAway(documents: readonly MemberDocument[]): boolean {
  return documents.some(({ keeping }) => keeping?.isAway === true);
}

export function pinningOf(
  documents: readonly MemberDocument[],
): Pinning | null {
  const kept = keptAmong(documents);
  if (kept.length === 0) {
    return null;
  }
  const pinned = kept.filter(({ keeping }) => keeping.isPinned).length;
  if (pinned === 0) {
    return "none";
  }
  return pinned === kept.length ? "all" : "some";
}
