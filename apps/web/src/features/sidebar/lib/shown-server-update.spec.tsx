import type { OrganisationServerUpdate } from "@repo/sdk";
import { expect, it } from "vitest";

import { shownServerUpdate } from "~/features/sidebar/lib/shown-server-update";

const OFFERED: OrganisationServerUpdate = {
  orgId: "northwind",
  organisation: "Northwind",
  version: "0.8.0",
  way: "none",
  offered: {
    version: "0.9.0",
    url: "https://example.com/0.9.0",
    breaking: { changes: [], isComplete: true },
    outdatedDevices: null,
  },
  progress: null,
};
const ACME = { ...OFFERED, orgId: "acme", organisation: "Acme" };
const RUNNING: OrganisationServerUpdate = {
  ...ACME,
  progress: {
    from: "0.8.0",
    to: "0.9.0",
    phase: "updating",
    failure: null,
    isWatched: true,
  },
};

function shown(
  updates: OrganisationServerUpdate[],
  dismissed: Record<string, string> = {},
): string | null {
  return (
    shownServerUpdate({
      updates,
      connections: [],
      current: "acme",
      dismissed,
    })?.orgId ?? null
  );
}

it("shows the organization on screen first, then another one", () => {
  expect(shown([OFFERED, ACME])).toBe("acme");
  expect(shown([OFFERED])).toBe("northwind");
  expect(shown([])).toBeNull();
});

it("stays away once dismissed, until a newer version is out", () => {
  expect(shown([ACME], { acme: "0.9.0" })).toBeNull();
  expect(shown([ACME], { acme: "0.8.5" })).toBe("acme");
});

it("shows an update that runs before anything else, dismissed or not", () => {
  expect(shown([OFFERED, RUNNING], { acme: "0.9.0" })).toBe("acme");
});

it("says nothing when the server is up to date", () => {
  expect(shown([{ ...ACME, offered: null }])).toBeNull();
});

it("offers nothing while the server has not said how it updates", () => {
  expect(shown([{ ...ACME, way: "unknown" }])).toBeNull();
});
