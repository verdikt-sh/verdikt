import { expect, it } from "vitest";

import { organizationSync } from "~/features/settings/lib/organization-sync";

it.each([
  [{ state: "solo" }, { uploading: false, waiting: 0, lastSyncedAt: null }],
  [{ state: "synced" }, { uploading: false, waiting: 0, lastSyncedAt: null }],
  [
    {
      state: "uploading",
      again: false,
      tasks: { sent: 1, total: 4 },
      documents: { sent: 0, total: 2 },
      percent: 16,
    },
    { uploading: true, waiting: 0, lastSyncedAt: null },
  ],
  [
    { state: "offline", waiting: 2, lastSyncedAt: "2026-11-23T09:56:00.000Z" },
    { uploading: false, waiting: 2, lastSyncedAt: "2026-11-23T09:56:00.000Z" },
  ],
  [
    { state: "paused", waiting: 3 },
    { uploading: false, waiting: 3, lastSyncedAt: null },
  ],
] as const)("reads %o as what the Server row says", (status, sync) => {
  expect(organizationSync(status)).toEqual(sync);
});
