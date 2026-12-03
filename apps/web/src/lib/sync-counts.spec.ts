import { expect, it } from "vitest";

import {
  formatChangesWaiting,
  formatDocuments,
  formatSyncAnnouncement,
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

const LEAVE =
  "Your conversations are copied to the server unless its administrator turned that off. Verdikt shows them to no other member; they hold what your agents read and ran. No other code or terminal output leaves this device.";

it.each([
  {
    case: "every count",
    counts: { tasks: 65, documents: 236, comments: 168 },
    shared:
      "Your 65 tasks, their 236 documents and 168 comments go to the server and become",
  },
  {
    case: "one of each",
    counts: { tasks: 1, documents: 1, comments: 1 },
    shared:
      "Your 1 task, its 1 document and 1 comment go to the server and become",
  },
  {
    case: "tasks with nothing in them yet",
    counts: { tasks: 2, documents: 0, comments: 0 },
    shared:
      "Your 2 tasks, their 0 documents and 0 comments go to the server and become",
  },
  {
    case: "no task",
    counts: { tasks: 0, documents: 0, comments: 0 },
    shared: "What you make from now on goes to the server and becomes",
  },
  {
    case: "no counts yet",
    counts: null,
    shared:
      "Your tasks, their documents and comments go to the server and become",
  },
])("announces what connecting shares with $case", ({ counts, shared }) => {
  expect(formatSyncAnnouncement(counts, "the organization")).toBe(
    `${shared} visible to everyone in the organization. ${LEAVE}`,
  );
});

it("names the organization it joins", () => {
  expect(
    formatSyncAnnouncement({ tasks: 1200, documents: 3, comments: 0 }, "Acme"),
  ).toBe(
    `Your 1,200 tasks, their 3 documents and 0 comments go to the server and become visible to everyone in Acme. ${LEAVE}`,
  );
});
