import type { MemberDocument, MemberDocumentCopyState } from "@repo/sdk";
import { expect, it, vi } from "vitest";

import { anyAway, pinningOf, stayText, staysOf } from "~/lib/document-stay";
import { memberDocumentsOf } from "~/lib/member-document";

vi.mock("~/lib/host", () => ({ hostPlatform: "linux" }));

const NOW = new Date("2026-12-30T12:00:00.000Z");

const HERE: MemberDocumentCopyState = {
  isAway: false,
  isLoading: false,
  keptUntil: null,
  isPinned: false,
};

function memberDocument(
  path: string,
  keeping: Partial<MemberDocumentCopyState> | null,
): MemberDocument {
  return {
    id: path,
    path,
    kind: "markdown",
    size: 14_000_000,
    updatedAt: "2026-12-29T12:00:00.000Z",
    openComments: 0,
    title: null,
    excerpt: null,
    keeping: keeping === null ? null : { ...HERE, ...keeping },
  };
}

function staysFor(documents: readonly MemberDocument[]) {
  return staysOf(memberDocumentsOf(documents), { documents, now: NOW });
}

it.each([
  ["2027-01-06T12:00:00.000Z", "Here for 7 days"],
  ["2027-01-06T12:00:59.000Z", "Here for 7 days"],
  ["2027-01-29T11:00:00.000Z", "Here for 30 days"],
  ["2026-12-31T12:00:00.000Z", "Here until tomorrow"],
  ["2026-12-30T12:20:00.000Z", "Here until later today"],
  ["2026-12-30T11:00:00.000Z", "Here until later today"],
])("says how long a document kept until %s stays: %s", (keptUntil, text) => {
  expect(stayText({ keptUntil, isPinned: false }, NOW)).toBe(text);
});

it("says a document with no date is kept, and one always kept so, on this computer", () => {
  expect(stayText(HERE, NOW)).toBe("Kept on this computer");
  expect(stayText({ ...HERE, isPinned: true }, NOW)).toBe(
    "Always kept on this computer",
  );
});

it("gives each document its state and size, a download before the server", () => {
  const stays = staysFor([
    memberDocument("a.md", { isAway: true }),
    memberDocument("b.md", { isAway: true, isLoading: true }),
    memberDocument("c.md", { isPinned: true }),
  ]);

  expect(stays.get("a.md")).toEqual({
    state: "away",
    text: "On the server",
    size: "14 MB",
  });
  expect(stays.get("b.md")?.text).toBe("Downloading…");
  expect(stays.get("c.md")?.text).toBe("Always kept on this computer");
});

it("says nothing of a document whose place is not known", () => {
  expect(staysFor([memberDocument("a.md", null)]).size).toBe(0);
  expect(pinningOf([memberDocument("a.md", null)])).toBeNull();
  expect(anyAway([memberDocument("a.md", null)])).toBe(false);
});

it("says whether all, some or none of the documents are always kept", () => {
  const free = memberDocument("a.md", {});
  const pinned = memberDocument("b.md", { isPinned: true });

  expect(pinningOf([free])).toBe("none");
  expect(pinningOf([free, pinned])).toBe("some");
  expect(pinningOf([pinned])).toBe("all");
});
