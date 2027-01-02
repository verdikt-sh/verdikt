import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { StorageLimit } from "~/storage/domain/storage-limit/storage-limit";
import {
  firstPolicy,
  limitsOf,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { MeasuredKindName } from "~/storage/domain/stored-kind";

import { StorageTotalService } from "./storage-total.service";

const NOW = new Date("2026-12-10T15:42:00.000Z");

let limit: StorageLimit;
let policies: StoragePolicy[];
let sizes: Partial<Record<MeasuredKindName, number>>;
let days: Partial<Record<MeasuredKindName, string>>;
let isHeld: boolean;
const pruneUnder = vi.fn(() => Promise.resolve());

function total(): StorageTotalService {
  return new StorageTotalService(
    {
      find: () => Promise.resolve(limit),
      save: () => Promise.resolve(true),
      applyDue: (_organizationId, at) => {
        const { pending } = limit;
        if (pending !== null && pending.effectiveAt <= at) {
          limit = { ...limit, maxBytes: pending.maxBytes, pending: null };
          return Promise.resolve(true);
        }
        return Promise.resolve(false);
      },
    },
    { all: () => Promise.resolve(policies) },
    {
      since: ({ day }) =>
        Promise.resolve(
          (Object.keys(sizes) as MeasuredKindName[])
            .map((kind) => ({
              day: days[kind] ?? "2026-12-10",
              kind,
              bytes: sizes[kind] ?? 0,
              count: 1,
              heldBytes: null,
            }))
            .filter((measured) => measured.day >= day),
        ),
    },
    { pruneUnder },
    { isHeld: () => Promise.resolve(isHeld) },
    { organizationId: () => "org-1" } as AccountsService,
    new ClockService(new FakeClockAdapter(NOW)),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  limit = { maxBytes: 100, revision: 1, pending: null };
  policies = [firstPolicy("documents", 0), firstPolicy("load", 0)];
  sizes = { documents: 60, load: 40, costs: 50 };
  days = {};
  isHeld = false;
});

describe("StorageTotalService.makeRoom", () => {
  it("takes from each kind that deletes the same share, for what no policy deletes too", async () => {
    await expect(total().makeRoom()).resolves.toBe(true);

    const asked = { policyRevision: 1, limitRevision: 1 };
    expect(pruneUnder.mock.calls).toEqual([
      [{ kind: "documents", maxBytes: 30, ...asked }],
      [{ kind: "load", maxBytes: 20, ...asked }],
    ]);
  });

  it("takes nothing from a kind that stops when it is full", async () => {
    policies = [
      { ...firstPolicy("documents", 0), whenFull: "stop" },
      firstPolicy("load", 0),
    ];
    limit = { maxBytes: 120, revision: 1, pending: null };

    await total().makeRoom();

    expect(pruneUnder.mock.calls).toEqual([
      [{ kind: "load", maxBytes: 10, policyRevision: 1, limitRevision: 1 }],
    ]);
  });

  it("deletes nothing when the rest fills the limit alone, and everything is full", async () => {
    policies = [
      { ...firstPolicy("documents", 0), whenFull: "stop" },
      firstPolicy("load", 0),
    ];
    limit = { maxBytes: 110, revision: 1, pending: null };

    await expect(total().makeRoom()).resolves.toBe(false);

    expect(pruneUnder).not.toHaveBeenCalled();
    await expect(total().bytesPast(110)).resolves.toBe(0);
    await expect(total().full()).resolves.toEqual({
      isEverything: true,
      kinds: ["documents"],
    });
  });

  it("deletes nothing without a limit, under it, while deletions are held, or before a lower one is due", async () => {
    limit = { maxBytes: null, revision: 0, pending: null };
    await expect(total().makeRoom()).resolves.toBe(false);

    limit = { maxBytes: 150, revision: 1, pending: null };
    await expect(total().makeRoom()).resolves.toBe(false);

    limit = {
      maxBytes: null,
      revision: 1,
      pending: {
        maxBytes: 1,
        effectiveAt: new Date(NOW.getTime() + 1),
      },
    };
    await expect(total().makeRoom()).resolves.toBe(false);

    limit = { maxBytes: 1, revision: 1, pending: null };
    isHeld = true;
    await expect(total().makeRoom()).resolves.toBe(false);

    expect(pruneUnder).not.toHaveBeenCalled();
  });

  it("applies a lower limit once it is due", async () => {
    limit = {
      maxBytes: null,
      revision: 1,
      pending: { maxBytes: 100, effectiveAt: NOW },
    };

    await expect(total().makeRoom()).resolves.toBe(true);
    expect(pruneUnder).toHaveBeenCalled();
  });

  it("says so when a lower limit applies, even when it deletes nothing", async () => {
    limit = {
      maxBytes: null,
      revision: 1,
      pending: { maxBytes: 1000, effectiveAt: NOW },
    };

    await expect(total().makeRoom()).resolves.toBe(true);
    expect(pruneUnder).not.toHaveBeenCalled();
  });
});

describe("StorageTotalService.takesFromOthers", () => {
  const stopping = {
    kind: "documents",
    limits: { ...limitsOf(firstPolicy("documents", 0)), whenFull: "stop" },
  } as const;

  beforeEach(() => {
    limit = { maxBytes: 120, revision: 1, pending: null };
  });

  it("is so of a kind that stops, for the others then give its share too", async () => {
    await expect(total().takesFromOthers(stopping)).resolves.toBe(true);
  });

  it("is not so without a limit, under it, or when nothing is deleted any more", async () => {
    for (const maxBytes of [null, 150, 110]) {
      limit = { maxBytes, revision: 1, pending: null };
      await expect(total().takesFromOthers(stopping)).resolves.toBe(false);
    }
  });

  it("takes no more from the others while the kind that stops waits", async () => {
    policies = [
      {
        ...firstPolicy("documents", 0),
        pending: {
          limits: stopping.limits,
          bytes: 0,
          count: 0,
          effectiveAt: new Date(NOW.getTime() + 1),
        },
      },
      firstPolicy("load", 0),
    ];

    await total().makeRoom();

    expect(pruneUnder.mock.calls).toEqual([
      [{ kind: "load", maxBytes: 28, policyRevision: 1, limitRevision: 1 }],
    ]);
  });
});

describe("StorageTotalService", () => {
  it("announces what a lower limit would delete", async () => {
    await expect(total().bytesPast(120)).resolves.toBe(30);
    await expect(total().bytesPast(500)).resolves.toBe(0);
  });

  it("still says that a kind is full when it could not be measured for days", async () => {
    policies = [
      { ...firstPolicy("documents", 0), whenFull: "stop", maxBytes: 60 },
    ];
    days = { documents: "2026-12-05" };
    limit = { maxBytes: null, revision: 0, pending: null };

    await expect(total().full()).resolves.toMatchObject({
      kinds: ["documents"],
    });
  });

  it("says which kinds are full, by their own limit or by the organization's", async () => {
    policies = [
      { ...firstPolicy("documents", 0), whenFull: "stop", maxBytes: 60 },
      { ...firstPolicy("load", 0), whenFull: "stop" },
    ];
    limit = { maxBytes: 1000, revision: 1, pending: null };
    await expect(total().full()).resolves.toEqual({
      isEverything: false,
      kinds: ["documents"],
    });

    limit = { maxBytes: 150, revision: 1, pending: null };
    await expect(total().full()).resolves.toEqual({
      isEverything: true,
      kinds: ["documents", "load"],
    });
  });
});
