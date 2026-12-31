import { ClockService } from "@repo/core/modules/clock/clock.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { TakenSnapshot } from "~/storage/database/storage-snapshot.repository.port";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import type { StoragePolicy } from "~/storage/domain/storage-policy";
import type { StoredKind, StoredKindName } from "~/storage/domain/stored-kind";

import { StorageTickService } from "./storage-tick.service";
import { StoredKindsService } from "./stored-kinds.service";

const HOUR_MS = 3_600_000;

const GIGABYTE = 1_000_000_000;

const STARTED = new Date("2026-12-10T22:30:00.000Z");

let seeded: StoragePolicy[];
let saved: TakenSnapshot[];
let warnings: string[];
let published: unknown[];

function tickOf({
  maxBytes = 20 * GIGABYTE,
  kinds = [],
  pruneAll = () => Promise.resolve(false),
  makeRoom = () => Promise.resolve(false),
  resizePending = () => Promise.resolve(),
  refresh = () => Promise.resolve(),
}: {
  maxBytes?: number;
  kinds?: readonly StoredKind[];
  pruneAll?: () => Promise<boolean>;
  makeRoom?: () => Promise<boolean>;
  resizePending?: () => Promise<void>;
  refresh?: () => Promise<void>;
} = {}): StorageTickService {
  const registry = new StoredKindsService();
  for (const kind of kinds) {
    registry.register(kind);
  }
  return new StorageTickService(
    registry,
    { pruneAll, resizePending },
    { makeRoom },
    {
      start: () => Promise.resolve(),
      markToday: () => Promise.resolve(),
    },
    {
      seed: ({ policies }) => {
        seeded.push(...policies);
        return Promise.resolve();
      },
    },
    {
      save: (snapshot) => {
        saved.push(snapshot);
        return Promise.resolve();
      },
    },
    { refresh },
    { organizationId: () => "org-1" } as AccountsService,
    { getConversationsMaxBytes: () => maxBytes },
    new ClockService({
      now: () => new Date(),
      elapsed: () => 0,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => {} }),
    }),
    {
      warn: (message) => {
        warnings.push(message);
      },
    },
    {
      publish: (event: unknown) => {
        published.push(event);
      },
    },
  );
}

function kindOf(name: StoredKindName, sizes: readonly number[]) {
  const measure = vi.fn<() => Promise<{ bytes: number; count: number }>>();
  for (const bytes of sizes) {
    measure.mockResolvedValueOnce({ bytes, count: 1 });
  }
  return {
    name,
    measure,
    shares: () => Promise.resolve([]),
    preview: () => Promise.resolve({ bytes: 0, count: 0 }),
    prune: () => Promise.resolve(),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: STARTED });
  seeded = [];
  saved = [];
  warnings = [];
  published = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("StorageTickService", () => {
  it("seeds every kind to be kept without limit, the conversations under the cap of the operator", async () => {
    await tickOf().start();

    const unlimited = {
      keep: true,
      maxAgeDays: null,
      maxBytes: null,
      revision: 1,
      confirmed: false,
      afterArchiveDays: null,
      whenFull: "delete",
      pending: null,
    };
    expect(seeded).toEqual([
      { ...unlimited, kind: "conversations", maxBytes: 20 * GIGABYTE },
      { ...unlimited, kind: "documents" },
      { ...unlimited, kind: "comments" },
      { ...unlimited, kind: "frictions" },
      { ...unlimited, kind: "skill-uses" },
      { ...unlimited, kind: "load" },
      { ...unlimited, kind: "replaced-documents" },
    ]);
  });

  it("seeds the conversations as not kept when the operator turned their copy off", async () => {
    await tickOf({ maxBytes: 0 }).start();

    expect(seeded[0]).toMatchObject({
      kind: "conversations",
      keep: false,
      maxBytes: null,
    });
  });

  it("measures at startup, then every hour, under the day it is", async () => {
    const tick = tickOf({ kinds: [kindOf("documents", [10, 20, 30])] });

    await tick.start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    const snapshot = {
      organizationId: "org-1",
      kind: "documents",
      count: 1,
      heldBytes: null,
    };
    expect(saved).toEqual([
      { ...snapshot, day: "2026-12-10", bytes: 10 },
      { ...snapshot, day: "2026-12-10", bytes: 20 },
      { ...snapshot, day: "2026-12-11", bytes: 30 },
    ]);
  });

  it("measures the other kinds when one fails, and tries it again the next hour", async () => {
    const failing = kindOf("conversations", []);
    failing.measure
      .mockRejectedValueOnce(new Error("no such table"))
      .mockResolvedValueOnce({ bytes: 5, count: 1 });
    const tick = tickOf({
      kinds: [failing, kindOf("documents", [10, 20])],
    });

    await tick.start();
    expect(saved).toMatchObject([{ kind: "documents", bytes: 10 }]);
    expect(warnings).toEqual(["the storage of a kind could not be measured"]);

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(saved.slice(1)).toMatchObject([
      { kind: "conversations", bytes: 5 },
      { kind: "documents", bytes: 20 },
    ]);
  });

  it("deletes nothing at startup, and prunes at every hour before it measures", async () => {
    const pruneAll = vi.fn(() => Promise.resolve(false));
    const tick = tickOf({
      kinds: [kindOf("documents", [10, 20])],
      pruneAll,
    });

    await tick.start();
    expect(pruneAll).not.toHaveBeenCalled();

    pruneAll.mockImplementationOnce(() => {
      expect(saved).toHaveLength(1);
      return Promise.resolve(false);
    });
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(pruneAll).toHaveBeenCalledOnce();
    expect(saved).toHaveLength(2);
  });

  it("computes the storage alert after each measure, and goes on when it cannot", async () => {
    const refresh = vi.fn(() => {
      expect(saved).toHaveLength(refresh.mock.calls.length);
      return Promise.resolve();
    });
    const tick = tickOf({
      kinds: [kindOf("documents", [10, 20, 30])],
      refresh,
    });

    await tick.start();
    await tick.measureAgain();
    expect(refresh).toHaveBeenCalledTimes(2);

    refresh.mockRejectedValueOnce(new Error("no such table"));
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(warnings).toEqual(["the storage alert could not be computed"]);
  });

  it("says the storage changed only after an hour that moved a size", async () => {
    const tick = tickOf({ kinds: [kindOf("documents", [10, 10, 20])] });

    await tick.start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(published).toEqual([]);

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(published).toEqual([new StorageChangedEvent("org-1")]);
  });

  it("says the storage changed when a count moves at the same size", async () => {
    const kind = kindOf("documents", [10]);
    kind.measure.mockResolvedValueOnce({ bytes: 10, count: 2 });

    await tickOf({ kinds: [kind] }).start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(published).toEqual([new StorageChangedEvent("org-1")]);
  });

  it("measures again once room was made under the limit of the organization, then sizes what waits", async () => {
    const steps: string[] = [];
    const tick = tickOf({
      kinds: [kindOf("documents", [10, 20, 5])],
      makeRoom: () => {
        steps.push(`room after ${String(saved.at(-1)?.bytes)}`);
        return Promise.resolve(true);
      },
      resizePending: () => {
        steps.push(`resize after ${String(saved.at(-1)?.bytes)}`);
        return Promise.resolve();
      },
    });

    await tick.start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(steps).toEqual(["room after 20", "resize after 5"]);
  });

  it("makes room from sizes measured after the prune, not from a measure under way", async () => {
    const before = Promise.withResolvers<{ bytes: number; count: number }>();
    const pruned = Promise.withResolvers<boolean>();
    const kind = kindOf("documents", [100]);
    kind.measure
      .mockReturnValueOnce(before.promise)
      .mockResolvedValueOnce({ bytes: 10, count: 1 });
    const makeRoom = vi.fn(() => {
      expect(saved.at(-1)).toMatchObject({ bytes: 10 });
      return Promise.resolve(false);
    });
    const tick = tickOf({
      kinds: [kind],
      pruneAll: () => pruned.promise,
      makeRoom,
    });
    await tick.start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    const again = tick.measureAgain();
    await vi.advanceTimersByTimeAsync(0);
    pruned.resolve(false);
    await vi.advanceTimersByTimeAsync(0);
    before.resolve({ bytes: 100, count: 1 });
    await again;
    await vi.advanceTimersByTimeAsync(0);

    expect(makeRoom).toHaveBeenCalledOnce();
    expect(warnings).toEqual([]);
  });

  it("makes no room from sizes it could not measure", async () => {
    const kind = kindOf("documents", [100]);
    kind.measure
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce({ bytes: 10, count: 1 });
    const makeRoom = vi.fn(() => Promise.resolve(false));
    await tickOf({ kinds: [kind], makeRoom }).start();

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(makeRoom).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(makeRoom).toHaveBeenCalledOnce();
  });

  it("says the storage changed when a policy that waited applies, whatever the sizes", async () => {
    await tickOf({ pruneAll: () => Promise.resolve(true) }).start();

    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(published).toEqual([new StorageChangedEvent("org-1")]);
  });

  it("sizes what waits once a day", async () => {
    const resizePending = vi.fn(() => Promise.resolve());
    await tickOf({ resizePending }).start();

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(resizePending).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(resizePending).toHaveBeenCalledTimes(2);
  });

  it("goes on when no room could be made", async () => {
    const resizePending = vi.fn(() => Promise.resolve());
    await tickOf({
      makeRoom: () => Promise.reject(new Error("the disk is gone")),
      resizePending,
    }).start();

    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(warnings).toEqual([
      "the storage could not be brought under its limit",
    ]);
    expect(resizePending).toHaveBeenCalledOnce();
  });

  it("does not prune again while a prune is still running", async () => {
    const pruned = Promise.withResolvers<boolean>();
    const pruneAll = vi.fn(() => pruned.promise);
    await tickOf({ pruneAll }).start();

    await vi.advanceTimersByTimeAsync(2 * HOUR_MS);
    expect(pruneAll).toHaveBeenCalledOnce();

    pruned.resolve(false);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(pruneAll).toHaveBeenCalledTimes(2);
  });

  it("measures again after the measure under way, for what was removed since", async () => {
    const first = Promise.withResolvers<{ bytes: number; count: number }>();
    const kind = kindOf("documents", []);
    kind.measure
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ bytes: 4, count: 1 });
    const tick = tickOf({ kinds: [kind] });
    const started = tick.start();
    await vi.advanceTimersByTimeAsync(0);

    const again = tick.measureAgain();
    first.resolve({ bytes: 9, count: 1 });
    await Promise.all([started, again]);

    expect(saved).toMatchObject([{ bytes: 9 }, { bytes: 4 }]);
  });

  it("does not measure again while a measure is still running", async () => {
    const slow = kindOf("documents", [10]);
    const measured = Promise.withResolvers<{ bytes: number; count: number }>();
    slow.measure.mockReturnValueOnce(measured.promise);
    const tick = tickOf({ kinds: [slow] });
    await tick.start();

    await vi.advanceTimersByTimeAsync(2 * HOUR_MS);
    expect(slow.measure).toHaveBeenCalledTimes(2);

    measured.resolve({ bytes: 20, count: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toMatchObject([{ bytes: 10 }, { bytes: 20 }]);
  });

  it("stops at the shutdown, once the measure under way is over", async () => {
    const slow = kindOf("documents", []);
    slow.measure.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ bytes: 10, count: 1 });
          }, 5_000);
        }),
    );
    const tick = tickOf({ kinds: [slow] });
    const started = tick.start();
    await vi.advanceTimersByTimeAsync(0);

    const stopped = tick.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(5_000);
    await Promise.all([started, stopped]);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);

    expect(saved).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never starts its rounds when it is stopped while it measures for the first time", async () => {
    const measured = Promise.withResolvers<{ bytes: number; count: number }>();
    const kind = kindOf("documents", []);
    kind.measure.mockReturnValueOnce(measured.promise);
    const pruneAll = vi.fn(() => Promise.resolve(false));
    const tick = tickOf({ kinds: [kind], pruneAll });
    const started = tick.start();
    await vi.advanceTimersByTimeAsync(0);

    const stopped = tick.beforeApplicationShutdown();
    measured.resolve({ bytes: 1, count: 1 });
    await Promise.all([started, stopped]);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(pruneAll).not.toHaveBeenCalled();
  });

  it("stops twice, and before it ever started, without harm", async () => {
    const tick = tickOf();

    await tick.beforeApplicationShutdown();
    await tick.start();
    await tick.beforeApplicationShutdown();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("says a size moved when a kind that could not be measured is measured again", async () => {
    const kind = kindOf("documents", [10]);
    kind.measure
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValueOnce({ bytes: 10, count: 1 })
      .mockResolvedValueOnce({ bytes: 12, count: 1 });
    await tickOf({ kinds: [kind] }).start();

    await vi.advanceTimersByTimeAsync(2 * HOUR_MS);
    expect(published).toEqual([]);

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(published).toEqual([new StorageChangedEvent("org-1")]);
  });

  it("stops its rounds at the shutdown, and waits for the measure one of them is in", async () => {
    const kind = kindOf("documents", [1]);
    const measured = Promise.withResolvers<{ bytes: number; count: number }>();
    kind.measure.mockReturnValueOnce(measured.promise);
    const tick = tickOf({ kinds: [kind] });
    await tick.start();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    const stopped = vi.fn();

    void tick.beforeApplicationShutdown().then(stopped);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(stopped).not.toHaveBeenCalled();

    measured.resolve({ bytes: 2, count: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toHaveBeenCalledOnce();
    expect(saved.map(({ bytes }) => bytes)).toEqual([1, 2]);
  });
});
