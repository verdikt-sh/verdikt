import type { ServerKeeps } from "@repo/sdk";
import { expect, it, vi } from "vitest";

import { storedItem } from "~/__tests__/device-storage";
import {
  daysLeftOnServer,
  serverKeepsText,
} from "~/features/settings/lib/server-keeps";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const FOREVER: ServerKeeps = {
  kind: "conversations",
  isKept: true,
  days: null,
  daysAfterArchive: null,
  maxBytes: null,
  hasTotalLimit: false,
  whenFull: "delete",
  startsAt: null,
};

it.each([
  [{}, "Northwind keeps conversations with no time limit."],
  [{ isKept: false }, "Northwind does not keep conversations."],
  [
    { daysAfterArchive: 365, maxBytes: 20_000_000_000 },
    "Northwind deletes conversations 1 year after archive, or sooner if they pass 20 GB.",
  ],
  [{ days: 30 }, "Northwind deletes conversations after 30 days."],
  [
    { hasTotalLimit: true },
    "Northwind deletes the oldest conversations once its server is full.",
  ],
  [
    { hasTotalLimit: true, whenFull: "stop" },
    "Northwind keeps conversations with no time limit.",
  ],
  [
    { daysAfterArchive: 90, startsAt: "2027-01-05T12:00:00.000Z" },
    "From 5 January, Northwind deletes conversations 90 days after archive.",
  ],
] as const)("says what the server does: %j", (rule, text) => {
  expect(
    serverKeepsText({
      name: "Northwind",
      what: "conversations",
      keeps: [{ ...FOREVER, ...rule }],
    }),
  ).toBe(text);
});

it("does not guess a rule it does not know", () => {
  expect(
    serverKeepsText({ name: "Acme", what: "documents", keeps: null }),
  ).toBe("What Acme keeps is not known on this Mac yet.");
});

it("counts the days left to what only the server has", () => {
  const now = Date.parse("2026-12-30T00:00:00.000Z");
  const moved = storedItem({
    where: "server",
    archivedAt: "2026-10-31T00:00:00.000Z",
  });
  const keeps = [{ ...FOREVER, daysAfterArchive: 90 }];

  expect(daysLeftOnServer(moved, { keeps, now })).toBe(30);
  expect(daysLeftOnServer(moved, { keeps: null, now })).toBeNull();
  expect(
    daysLeftOnServer({ ...moved, where: "both" }, { keeps, now }),
  ).toBeNull();
  expect(
    daysLeftOnServer(moved, {
      keeps: [
        {
          ...FOREVER,
          daysAfterArchive: 1,
          startsAt: "2027-01-06T00:00:00.000Z",
        },
      ],
      now,
    }),
  ).toBe(7);
});
