import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { PruneLimits } from "~/storage/domain/row-prune";
import type {
  PendingLimits,
  StoragePolicy,
} from "~/storage/domain/storage-policy";
import type {
  Leftovers,
  StoredKind,
  StoredKindName,
  StoredSize,
} from "~/storage/domain/stored-kind";

import { StoragePruningService } from "./storage-pruning.service";
import { StoredKindsService } from "./stored-kinds.service";

function kindOf(name: StoredKindName) {
  return {
    name,
    measure: () => Promise.resolve({ bytes: 0, count: 0 }),
    shares: () => Promise.resolve([]),
    preview: vi.fn<(limits: unknown) => Promise<StoredSize>>(() =>
      Promise.resolve({ bytes: 40, count: 4 }),
    ),
    prune: vi.fn<StoredKind["prune"]>(() => Promise.resolve()),
  };
}

function policyOf(overrides: Partial<StoragePolicy> = {}): StoragePolicy {
  return {
    kind: "frictions",
    keep: true,
    maxAgeDays: 30,
    maxBytes: null,
    revision: 2,
    confirmed: true,
    afterArchiveDays: null,
    whenFull: "delete",
    pending: null,
    ...overrides,
  };
}

const NOW = new Date("2026-12-10T10:00:00.000Z");

const AGED: PruneLimits = {
  keep: true,
  maxAgeDays: 30,
  maxBytes: null,
  archivedBefore: null,
  grant: null,
};

function agedBy(kind: StoredKindName, policyRevision = 2): PruneLimits {
  return {
    ...AGED,
    grant: {
      organizationId: "org-1",
      kind,
      policyRevision,
      limitRevision: null,
    },
  };
}

function pendingOf(effectiveAt: string): PendingLimits {
  return {
    limits: {
      keep: true,
      maxAgeDays: 7,
      afterArchiveDays: null,
      maxBytes: null,
      whenFull: "delete",
    },
    effectiveAt: new Date(effectiveAt),
    bytes: 1,
    count: 1,
  };
}

function pruningOf(
  kinds: readonly ReturnType<typeof kindOf>[],
  {
    find,
    isHeld = () => false,
    leftovers = [],
  }: {
    find: (kind: StoredKindName) => StoragePolicy | null;
    isHeld?: () => boolean;
    leftovers?: Leftovers[];
  },
) {
  const registry = new StoredKindsService();
  for (const kind of kinds) {
    registry.register(kind);
  }
  for (const left of leftovers) {
    registry.registerLeftovers(left);
  }
  const info = vi.fn();
  const warn = vi.fn();
  const applyDue = vi.fn(() => Promise.resolve(false));
  const resizePending = vi.fn(() => Promise.resolve());
  const clock = new ClockService(new FakeClockAdapter(NOW));
  const pruning = new StoragePruningService(
    registry,
    {
      find: (_organizationId, kind) => Promise.resolve(find(kind)),
      all: () =>
        Promise.resolve(
          kinds.flatMap(({ name }) => {
            const policy = find(name);
            return policy === null ? [] : [policy];
          }),
        ),
      applyDue,
      resizePending,
    },
    { isHeld: () => Promise.resolve(isHeld()) },
    { organizationId: () => "org-1" } as AccountsService,
    clock,
    { info, warn },
  );
  return { pruning, info, warn, applyDue, resizePending };
}

describe("StoragePruningService", () => {
  it("logs what a purge deleted, in all, even when it fails halfway, and nothing of an empty one", async () => {
    const frictions = kindOf("frictions");
    const { pruning, info, warn } = pruningOf([frictions], {
      find: () => policyOf(),
    });

    await pruning.prune("frictions");
    expect(info).not.toHaveBeenCalled();

    frictions.prune.mockImplementationOnce((_limits, onDeleted) => {
      onDeleted({ bytes: 40, count: 4 });
      onDeleted({ bytes: 2, count: 1 });
      return Promise.reject(new Error("busy"));
    });
    await pruning.prune("frictions");

    expect(info).toHaveBeenCalledExactlyOnceWith(
      "the storage of a kind was pruned",
      { kind: "frictions", rows: 5, bytes: 42 },
    );
    expect(warn).toHaveBeenCalledOnce();
  });

  it("prunes each kind under the policy someone confirmed", async () => {
    const kinds = [kindOf("frictions"), kindOf("load")] as const;
    const { pruning } = pruningOf(kinds, {
      find: (kind) => policyOf({ kind }),
    });

    await pruning.pruneAll();

    for (const { name, prune } of kinds) {
      expect(prune).toHaveBeenCalledExactlyOnceWith(
        agedBy(name),
        expect.any(Function),
      );
    }
  });

  it("deletes nothing the storage policy names while nobody confirmed it, and leaves a kind without one", async () => {
    const conversations = kindOf("conversations");
    const load = kindOf("load");
    const { pruning } = pruningOf([conversations, load], {
      find: (kind) =>
        kind === "load" ? null : policyOf({ confirmed: false, maxBytes: 1 }),
    });

    await pruning.pruneAll();

    expect(conversations.prune).toHaveBeenCalledExactlyOnceWith(
      {
        ...agedBy("conversations"),
        maxAgeDays: null,
      },
      expect.any(Function),
    );
    expect(load.prune).not.toHaveBeenCalled();
  });

  it("prunes the other kinds when one fails, and tries it again the next time", async () => {
    const failing = kindOf("conversations");
    failing.prune.mockRejectedValueOnce(new Error("the disk is gone"));
    const other = kindOf("load");
    const { pruning, warn } = pruningOf([failing, other], {
      find: () => policyOf(),
    });

    await pruning.pruneAll();
    expect(other.prune).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      "the storage of a kind could not be pruned",
      expect.objectContaining({ kind: "conversations" }),
    );

    await pruning.pruneAll();
    expect(failing.prune).toHaveBeenCalledTimes(2);
  });

  it("prunes one at a time, under the policy as it is by then", async () => {
    const kind = kindOf("frictions");
    const first = Promise.withResolvers<void>();
    kind.prune.mockReturnValueOnce(first.promise);
    let policy = policyOf();
    const { pruning } = pruningOf([kind], { find: () => policy });

    const pruned = [pruning.prune("frictions"), pruning.prune("frictions")];
    await vi.waitFor(() => {
      expect(kind.prune).toHaveBeenCalledOnce();
    });
    policy = policyOf({ maxAgeDays: null, revision: 3 });
    first.resolve();
    await Promise.all(pruned);

    expect(kind.prune).toHaveBeenCalledTimes(2);
    expect(kind.prune).toHaveBeenLastCalledWith(
      {
        ...agedBy("frictions", 3),
        maxAgeDays: null,
      },
      expect.any(Function),
    );
  });

  it("does not make a kind wait for the prune of another", async () => {
    const slow = kindOf("conversations");
    const long = Promise.withResolvers<void>();
    slow.prune.mockReturnValueOnce(long.promise);
    const other = kindOf("load");
    const { pruning } = pruningOf([slow, other], { find: () => policyOf() });

    const pruned = pruning.prune("conversations");
    await pruning.prune("load");

    expect(other.prune).toHaveBeenCalledOnce();
    long.resolve();
    await pruned;
  });

  it("deletes nothing while the server holds its deletions, then goes on", async () => {
    const kind = kindOf("frictions");
    let isHeld = true;
    const { pruning, applyDue } = pruningOf([kind], {
      find: () => policyOf(),
      isHeld: () => isHeld,
    });

    await pruning.pruneAll();
    await pruning.pruneUnder({
      kind: "frictions",
      maxBytes: 10,
      policyRevision: 2,
      limitRevision: 1,
    });
    expect(kind.prune).not.toHaveBeenCalled();
    expect(applyDue).not.toHaveBeenCalled();

    isHeld = false;
    await pruning.pruneAll();
    expect(kind.prune).toHaveBeenCalledOnce();
  });

  it("deletes past the size asked, only while both rules stand", async () => {
    const kind = kindOf("frictions");
    const { pruning } = pruningOf([kind], { find: () => policyOf() });

    await pruning.pruneUnder({
      kind: "frictions",
      maxBytes: 10,
      policyRevision: 2,
      limitRevision: 7,
    });

    expect(kind.prune).toHaveBeenCalledExactlyOnceWith(
      {
        ...AGED,
        maxAgeDays: null,
        maxBytes: 10,
        grant: {
          organizationId: "org-1",
          kind: "frictions",
          policyRevision: 2,
          limitRevision: 7,
        },
      },
      expect.any(Function),
    );
  });

  it("deletes by the rule in place while a stricter one waits", async () => {
    const kind = kindOf("frictions");
    const pending = pendingOf("2026-12-17T10:00:00.000Z");
    const { pruning, applyDue } = pruningOf([kind], {
      find: () => policyOf({ pending }),
    });

    await pruning.prune("frictions");

    expect(applyDue).toHaveBeenCalledExactlyOnceWith({
      organizationId: "org-1",
      kind: "frictions",
      at: NOW,
    });
    expect(kind.prune).toHaveBeenCalledExactlyOnceWith(
      agedBy("frictions"),
      expect.any(Function),
    );
  });

  it("deletes nothing by size for a kind that stops when it is full", async () => {
    const kind = kindOf("documents");
    const { pruning } = pruningOf([kind], {
      find: () => policyOf({ maxBytes: 10, whenFull: "stop" }),
    });

    await pruning.prune("documents");

    expect(kind.prune).toHaveBeenCalledExactlyOnceWith(
      agedBy("documents"),
      expect.any(Function),
    );
  });

  it("leaves out the tasks archived for longer than the policy keeps them", async () => {
    const kind = kindOf("documents");
    const { pruning } = pruningOf([kind], {
      find: () => policyOf({ maxAgeDays: null, afterArchiveDays: 9 }),
    });

    await pruning.prune("documents");

    expect(kind.prune).toHaveBeenCalledExactlyOnceWith(
      {
        ...agedBy("documents"),
        maxAgeDays: null,
        archivedBefore: new Date("2026-12-01T10:00:00.000Z"),
      },
      expect.any(Function),
    );
  });

  it("measures again what a waiting deletion would take", async () => {
    const kind = kindOf("frictions");
    const pending = pendingOf("2026-12-17T10:00:00.000Z");
    const { pruning, resizePending } = pruningOf([kind], {
      find: () => policyOf({ pending }),
    });

    await pruning.resizePending();

    expect(kind.preview).toHaveBeenCalledWith({ ...AGED, maxAgeDays: 7 });
    expect(resizePending).toHaveBeenCalledExactlyOnceWith({
      organizationId: "org-1",
      kind: "frictions",
      revision: 2,
      size: { bytes: 40, count: 4 },
    });
  });

  it("erases each hour what has been left for seven days, but during a hold", async () => {
    const erase = vi.fn<Leftovers["erase"]>((_before, onDeleted) => {
      onDeleted({ bytes: 40, count: 4 });
      return Promise.resolve();
    });
    let isHeld = true;
    const { pruning, info } = pruningOf([], {
      find: () => null,
      isHeld: () => isHeld,
      leftovers: [{ name: "replaced documents", erase }],
    });

    await pruning.pruneAll();
    expect(erase).not.toHaveBeenCalled();

    isHeld = false;
    await pruning.pruneAll();
    expect(erase).toHaveBeenCalledExactlyOnceWith(
      new Date("2026-12-03T10:00:00.000Z"),
      expect.any(Function),
    );
    expect(info).toHaveBeenCalledExactlyOnceWith(
      "leftovers of the storage were erased",
      { leftovers: "replaced documents", rows: 4, bytes: 40 },
    );
  });

  it("goes on with the other leftovers when some cannot be erased", async () => {
    const erase = vi.fn<Leftovers["erase"]>(() => Promise.resolve());
    const { pruning, warn } = pruningOf([], {
      find: () => null,
      leftovers: [
        { name: "broken", erase: () => Promise.reject(new Error("no store")) },
        { name: "replaced documents", erase },
      ],
    });

    await pruning.pruneAll();

    expect(warn).toHaveBeenCalledOnce();
    expect(erase).toHaveBeenCalledOnce();
  });

  it("warns of a kind no module stores", async () => {
    const { pruning, warn } = pruningOf([], { find: () => policyOf() });

    await pruning.prune("load");

    expect(warn).toHaveBeenCalledOnce();
  });
});
