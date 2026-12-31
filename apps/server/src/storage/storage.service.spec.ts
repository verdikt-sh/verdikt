import type { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { MissingTableException } from "~/libs/database/missing-table.exception";
import type { StoragePolicyRepositoryPort } from "~/storage/database/storage-policy.repository.port";
import type { StorageSnapshotRepositoryPort } from "~/storage/database/storage-snapshot.repository.port";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import {
  firstPolicy,
  limitsOf,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { StorageHoldService } from "~/storage/storage-hold.service";
import type { StorageTickService } from "~/storage/storage-tick.service";
import type { StorageTotalService } from "~/storage/storage-total.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";
import { StoredTasksService } from "~/storage/stored-tasks.service";

import { StorageService } from "./storage.service";

const NOW = new Date("2026-12-10T15:42:00.000Z");

const CAPPED: StoragePolicy = {
  ...firstPolicy("conversations", 100),
  confirmed: true,
};

let policy: () => Promise<StoragePolicy | null>;
let isHeld: boolean;
let restored: boolean;
const publish = vi.fn();
const readHold = vi.fn(() => Promise.resolve(isHeld));
const noteApp = vi.fn();

function storage(organizationId: string | null = "org-1"): StorageService {
  const clock = new ClockService(new FakeClockAdapter(NOW));
  return new StorageService(
    new StoredKindsService(),
    {} as StorageTickService,
    { find: () => policy() } as unknown as StoragePolicyRepositoryPort,
    {} as StorageSnapshotRepositoryPort,
    {
      organizationId: () => "org-1",
      findOrganizationId: () => Promise.resolve(organizationId),
    } as unknown as AccountsService,
    new CoreConfigService({ VERDIKT_CONVERSATIONS_MAX_GB: 0 }),
    clock,
    new BlobStoreService(new InMemoryBlobStoreAdapter()),
    {
      isHeld: readHold,
      noteRestore: () => Promise.resolve(restored),
      noteApp,
    } as unknown as StorageHoldService,
    {} as StorageTotalService,
    new StoredTasksService(),
    { publish } as unknown as EventBus,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  policy = () => Promise.resolve(CAPPED);
  isHeld = false;
  restored = false;
});

describe("StorageService.keeps", () => {
  it("follows the stored policy", async () => {
    await expect(storage().keeps("conversations")).resolves.toBe(true);
    policy = () => Promise.resolve({ ...CAPPED, keep: false });
    await expect(storage().keeps("conversations")).resolves.toBe(false);
  });

  it("goes on keeping what arrives while deletions are held, unless the operator turned it off", async () => {
    isHeld = true;
    policy = () => Promise.resolve({ ...CAPPED, keep: false });
    await expect(storage().keeps("conversations")).resolves.toBe(true);

    policy = () =>
      Promise.resolve({ ...CAPPED, keep: false, confirmed: false });
    await expect(storage().keeps("conversations")).resolves.toBe(false);
  });

  it("goes on keeping while a change that stops keeping waits", async () => {
    policy = () =>
      Promise.resolve({
        ...CAPPED,
        pending: {
          limits: { ...limitsOf(CAPPED), keep: false },
          effectiveAt: new Date("2026-12-17T15:42:00.000Z"),
          bytes: 1,
          count: 1,
        },
      });

    await expect(storage().keeps("conversations")).resolves.toBe(true);
  });

  it.each([
    ["no policy is stored", "org-1", () => Promise.resolve(null)],
    [
      "the server has no table yet",
      "org-1",
      () => Promise.reject(new MissingTableException("storage_policy")),
    ],
    ["it has no organization yet", null, () => Promise.resolve(CAPPED)],
  ])(
    "follows the operator's first choice while %s",
    async (...[, organizationId, find]) => {
      policy = find;

      const asked = storage(organizationId);

      await expect(asked.keeps("conversations")).resolves.toBe(false);
      await expect(asked.keeps("frictions")).resolves.toBe(true);
    },
  );
});

describe("StorageService.policyOf", () => {
  it("gives the size a kind is deleted past", async () => {
    await expect(storage().policyOf("conversations")).resolves.toEqual({
      keep: true,
      maxBytes: 100,
      confirmed: true,
      grant: {
        organizationId: "org-1",
        kind: "conversations",
        policyRevision: CAPPED.revision,
        limitRevision: null,
      },
    });
  });

  it("deletes past no size when the kind stops, or while deletions are held", async () => {
    policy = () => Promise.resolve({ ...CAPPED, whenFull: "stop" });
    await expect(storage().policyOf("conversations")).resolves.toMatchObject({
      maxBytes: null,
    });

    policy = () => Promise.resolve(CAPPED);
    isHeld = true;
    await expect(storage().policyOf("conversations")).resolves.toMatchObject({
      keep: true,
      maxBytes: null,
    });
  });
});

describe("StorageService.notePull", () => {
  it("tells the apps only when it started to hold the deletions", async () => {
    await storage().notePull({ wentBack: true });
    expect(publish).not.toHaveBeenCalled();

    restored = true;
    await storage().notePull({ wentBack: false });
    expect(publish).not.toHaveBeenCalled();
    expect(noteApp).toHaveBeenCalledTimes(2);

    await storage().notePull({ wentBack: true });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      new StorageChangedEvent("org-1"),
    );
  });
});
