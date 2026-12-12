import { describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { StoragePolicy } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

import { StoragePruningService } from "./storage-pruning.service";
import { StoredKindsService } from "./stored-kinds.service";

function kindOf(name: StoredKindName) {
  return {
    name,
    measure: () => Promise.resolve({ bytes: 0, count: 0 }),
    preview: () => Promise.resolve({ bytes: 0, count: 0 }),
    prune: vi.fn<(limits: unknown) => Promise<void>>(() => Promise.resolve()),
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
    ...overrides,
  };
}

function pruningOf(
  kinds: readonly ReturnType<typeof kindOf>[],
  find: (kind: StoredKindName) => StoragePolicy | null,
) {
  const registry = new StoredKindsService();
  for (const kind of kinds) {
    registry.register(kind);
  }
  const warn = vi.fn();
  const pruning = new StoragePruningService(
    registry,
    { find: (_organizationId, kind) => Promise.resolve(find(kind)) },
    { organizationId: () => "org-1" } as AccountsService,
    { warn },
  );
  return { pruning, warn };
}

describe("StoragePruningService", () => {
  it("prunes each kind under the policy someone confirmed", async () => {
    const kinds = [kindOf("frictions"), kindOf("load")] as const;
    const { pruning } = pruningOf(kinds, (kind) => policyOf({ kind }));

    await pruning.pruneAll();

    for (const { name, prune } of kinds) {
      expect(prune).toHaveBeenCalledExactlyOnceWith(policyOf({ kind: name }));
    }
  });

  it("deletes nothing under a policy nobody confirmed, or that does not exist", async () => {
    const kinds = [kindOf("conversations"), kindOf("load")] as const;
    const { pruning } = pruningOf(kinds, (kind) =>
      kind === "load" ? null : policyOf({ confirmed: false, maxBytes: 1 }),
    );

    await pruning.pruneAll();

    for (const { prune } of kinds) {
      expect(prune).not.toHaveBeenCalled();
    }
  });

  it("prunes the other kinds when one fails, and tries it again the next time", async () => {
    const failing = kindOf("conversations");
    failing.prune.mockRejectedValueOnce(new Error("the disk is gone"));
    const other = kindOf("load");
    const { pruning, warn } = pruningOf([failing, other], () => policyOf());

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
    const { pruning } = pruningOf([kind], () => policy);

    const pruned = [pruning.prune("frictions"), pruning.prune("frictions")];
    await vi.waitFor(() => {
      expect(kind.prune).toHaveBeenCalledOnce();
    });
    policy = policyOf({ maxAgeDays: null, revision: 3 });
    first.resolve();
    await Promise.all(pruned);

    expect(kind.prune).toHaveBeenCalledTimes(2);
    expect(kind.prune).toHaveBeenLastCalledWith(
      policyOf({ maxAgeDays: null, revision: 3 }),
    );
  });

  it("warns of a kind no module stores", async () => {
    const { pruning, warn } = pruningOf([], () => policyOf());

    await pruning.prune("load");

    expect(warn).toHaveBeenCalledOnce();
  });
});
