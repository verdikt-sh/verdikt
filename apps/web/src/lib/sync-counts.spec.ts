import { expect, it } from "vitest";

import {
  formatChangesWaiting,
  formatDocuments,
  formatTasks,
} from "~/lib/sync-counts";

it.each([
  [0, "0 tasks"],
  [1, "1 task"],
  [1200, "1,200 tasks"],
])("counts %i tasks as %s", (count, expected) => {
  expect(formatTasks(count)).toBe(expected);
});

it.each([
  [0, "0 documents"],
  [1, "1 document"],
  [236, "236 documents"],
])("counts %i documents as %s", (count, expected) => {
  expect(formatDocuments(count)).toBe(expected);
});

it.each([
  [1, "1 change waits on this device and goes up when it answers"],
  [3, "3 changes wait on this device and go up when it answers"],
  [1200, "1,200 changes wait on this device and go up when it answers"],
])("says %i waiting changes as %s", (count, expected) => {
  expect(formatChangesWaiting(count, "when it answers")).toBe(expected);
});
