import type { InsightsStorageAlert } from "@repo/sdk";
import { expect, it } from "vitest";

import { fullestOf, storageAlertText } from "~/lib/storage-alert-text";

const TOLD =
  "Every owner and admin got a notification, and every member sees a banner asking them to contact an admin.";

const GB = 1_000_000_000;

function alert(changes: Partial<InsightsStorageAlert> = {}) {
  return {
    subject: "conversations",
    bytes: 38.4 * GB,
    limit: 40 * GB,
    percent: 96,
    perMonth: 12.6 * GB,
    fullInDays: 4,
    since: "2026-12-01T10:00:00.000Z",
    whenFull: "delete" as const,
    ...changes,
  };
}

it("says that a kind that stops once full deletes nothing", () => {
  expect(storageAlertText(alert({ whenFull: "stop" })).detail).toContain(
    "Past it, nothing more is sent until there is room.",
  );
});

it("says how full a kind is, when it reaches its limit and what then happens", () => {
  expect(storageAlertText(alert())).toEqual({
    title: "Conversations are at 96% of their limit",
    sizes: "(38.4 GB of 40 GB).",
    detail: `At about 12.6 GB a month, they reach it in 4 days. Past it, the oldest are deleted to make room. ${TOLD}`,
  });
});

it.each([
  ["without a history", { perMonth: null, fullInDays: null }],
  ["without growth", { perMonth: -5, fullInDays: null }],
])("leaves the deadline out %s", (_case, changes) => {
  expect(storageAlertText(alert(changes)).detail).toBe(
    `Past it, the oldest are deleted to make room. ${TOLD}`,
  );
});

it("says what a full disk means", () => {
  expect(
    storageAlertText(
      alert({
        subject: "disk",
        bytes: 40 * GB,
        percent: 100,
        fullInDays: 0,
      }),
    ),
  ).toEqual({
    title: "The server's disk is 100% full",
    sizes: "(40 GB of 40 GB).",
    detail: `The server cannot save anything more until there is room. ${TOLD}`,
  });
});

it("picks the subject nearest to its limit", () => {
  const disk = alert({ subject: "disk", percent: 97 });

  expect(fullestOf([alert(), disk])).toBe(disk);
  expect(fullestOf([])).toBeUndefined();
});
