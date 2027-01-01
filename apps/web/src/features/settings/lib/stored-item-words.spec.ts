import { expect, it, vi } from "vitest";

import { storedItem } from "~/__tests__/device-storage";
import {
  moveReasonText,
  usedText,
  removalTimeText,
  removedFacts,
  taskText,
  whereText,
} from "~/features/settings/lib/stored-item-words";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

it.each([
  [null, "on 5 January or later"],
  [1000, "once Verdikt has run 1 more hour"],
  [4.2 * 3_600_000, "once Verdikt has run 5 more hours"],
])("says when a removal leaves with %s ms left to run", (left, text) => {
  expect(
    removalTimeText({
      id: "r1",
      kind: "run-code",
      scope: "default",
      bytes: 1,
      count: 1,
      askedAt: "2026-12-29T12:00:00.000Z",
      leavesAt: "2027-01-05T12:00:00.000Z",
      runningLeftMs: left,
    }),
  ).toBe(text);
});

it.each([
  [{ where: "device" }, "Only this Mac"],
  [{ where: "device", kind: "ignored-files" }, "Only this Mac, ignored by git"],
  [
    { where: "device", kind: "caches", comesBack: "rebuilt" },
    "This Mac, can be rebuilt",
  ],
  [{ where: "both", comesBack: "server" }, "This Mac and server"],
  [{ where: "both" }, "This Mac, part on server"],
  [{ where: "server" }, "Server"],
  [
    { where: "both", leavesAt: "2027-01-05T12:00:00.000Z" },
    "Leaves this Mac on 5 January",
  ],
  [
    { where: "device", leavesAt: "2027-01-05T12:00:00.000Z" },
    "Deleted on 5 January or later",
  ],
] as const)("says where %j is", (item, text) => {
  expect(whereText(storedItem(item), null)).toBe(text);
});

it("says when the server deletes it", () => {
  const item = storedItem({ where: "server" });

  expect(whereText(item, 1)).toBe("Server, deleted in 1 day");
  expect(whereText(item, 30)).toBe("Server, deleted in 30 days");
});

it("says what comes back and what is gone for good", () => {
  expect(
    removedFacts([
      storedItem({ comesBack: "server", bytes: 1 }),
      storedItem({ kind: "ignored-files", bytes: 2 }),
      storedItem({ kind: "run-code", bytes: 3 }),
      storedItem({ kind: "caches", comesBack: "rebuilt", bytes: 4 }),
    ]).map(({ title, bytes }) => [title, bytes]),
  ).toEqual([
    ["Can come back", 5],
    ["Ignored by git", 2],
    ["Exists only on this Mac", 3],
  ]);
});

it("marks the task of an archived item", () => {
  expect(taskText(storedItem())).toBe("Add rate limiting");
  expect(taskText(storedItem({ archivedAt: "2026-12-01T00:00:00.000Z" }))).toBe(
    "Add rate limiting, archived",
  );
  expect(taskText(storedItem({ taskTitle: null }))).toBe("–");
});

it.each([
  [null, "–"],
  ["2027-01-05T00:30:00", "Today"],
  ["2027-01-04T23:30:00", "Yesterday"],
  ["2026-12-24T12:00:00", "12 days ago"],
])("says an item used on %s was used %s", (used, text) => {
  const lastUsedAt = used === null ? null : new Date(used).toISOString();

  expect(
    usedText(
      storedItem({ lastUsedAt }),
      new Date("2027-01-05T12:00:00").getTime(),
    ),
  ).toBe(text);
});

it("says of the documents of an archived task that they were never sent, not that they wait", () => {
  expect(moveReasonText("not-sent", "archived-documents")).toBe(
    "Archived before its documents were ever sent",
  );
  expect(moveReasonText("not-sent", "conversations")).toBe(
    "Not fully sent yet",
  );
  expect(moveReasonText("unreachable", "archived-documents")).toBe(
    "The server cannot be reached",
  );
});
