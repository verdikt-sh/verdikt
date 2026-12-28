import type { OrganisationServerUpdate } from "@repo/sdk";
import { expect, it, vi } from "vitest";

import { serverUpdateReread } from "~/lib/server-update-query";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({});
});

const UPDATE: OrganisationServerUpdate = {
  orgId: "northwind",
  organisation: "Northwind",
  version: "0.8.0",
  way: "compose",
  offered: null,
  progress: null,
};

function during(
  phase: "updating" | "migrating" | "done" | "failed" | "late",
  isWatched: boolean,
): OrganisationServerUpdate {
  return {
    ...UPDATE,
    progress: { from: "0.8.0", to: "0.9.0", phase, failure: null, isWatched },
  };
}

it("reads often while the server updates, less once late, and stops in the end", () => {
  expect(serverUpdateReread(during("updating", true))).toBe(3000);
  expect(serverUpdateReread(during("migrating", true))).toBe(3000);
  expect(serverUpdateReread(during("late", true))).toBe(30_000);
  expect(serverUpdateReread(during("late", false))).toBe(false);
  expect(serverUpdateReread(during("done", false))).toBe(false);
  expect(serverUpdateReread(UPDATE)).toBe(false);
  expect(serverUpdateReread(null)).toBe(false);
});

it("asks again by itself while a server has not said how it updates", () => {
  expect(serverUpdateReread({ ...UPDATE, way: "unknown" })).toBe(60_000);
});
