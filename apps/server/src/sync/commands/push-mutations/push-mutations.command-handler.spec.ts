import { setImmediate } from "node:timers/promises";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { DocumentsService } from "~/documents/documents.service";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import type {
  Applied,
  MutationToApply,
  RefusalToRecord,
  SyncRepository,
} from "~/sync/database/sync.repository";

import { PushMutationsCommand } from "./push-mutations.command";
import { PushMutationsCommandHandler } from "./push-mutations.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const DOCUMENT = "0195f0c4-5b7a-7000-8000-0000000000d1";
const TASK = "0195f0c4-5b7a-7000-8000-0000000000a1";
const AT = "2026-11-26T10:00:00.000Z";

class CountingBlobStore extends InMemoryBlobStoreAdapter {
  public readonly lookups: string[] = [];

  public mostAtOnce = 0;

  #atOnce = 0;

  public override async has(key: string): Promise<boolean> {
    this.lookups.push(key);
    this.#atOnce += 1;
    this.mostAtOnce = Math.max(this.mostAtOnce, this.#atOnce);
    await setImmediate();
    this.#atOnce -= 1;
    return super.has(key);
  }
}

class RecordingSync {
  public readonly order: number[] = [];

  public apply({ mutationId }: MutationToApply): Promise<Applied> {
    this.order.push(mutationId);
    return Promise.resolve({ status: "applied", reached: mutationId });
  }

  public recordRefusal({
    mutationId,
    code,
  }: RefusalToRecord): Promise<Applied> {
    this.order.push(mutationId);
    return Promise.resolve({ status: "refused", code });
  }

  public lastMutationId(): Promise<number> {
    return Promise.resolve(this.order.at(-1) ?? 0);
  }

  public reached(): Promise<number> {
    return Promise.resolve(0);
  }
}

function hashOf(index: number): string {
  return index.toString(16).padStart(64, "0");
}

function documentSave(
  contentHash: string,
  deletedAt: string | null = null,
): Record<string, unknown> {
  return {
    id: DOCUMENT,
    visibility: "organization",
    createdAt: AT,
    updatedAt: AT,
    deletedAt,
    taskId: TASK,
    path: ".verdikt/tasks/fix-login/plan.md",
    contentHash,
    size: 10,
  };
}

function push(args: Record<string, unknown>[]): PushMutationsCommand {
  return new PushMutationsCommand({
    memberId: "member-1",
    clientId: "client-1",
    mutations: args.map((arg, index) => ({
      id: index + 1,
      name: "document.save",
      args: arg,
    })),
  });
}

function handlerOver(
  blobs: CountingBlobStore,
  sync: RecordingSync,
): PushMutationsCommandHandler {
  return new PushMutationsCommandHandler(
    sync as unknown as SyncRepository,
    { organizationId: () => ORGANIZATION } as unknown as AccountsService,
    new ClockService(new FakeClockAdapter()),
    new DocumentsService(new BlobStoreService(blobs)),
  );
}

async function holding(hashes: string[]): Promise<CountingBlobStore> {
  const blobs = new CountingBlobStore();
  for (const hash of hashes) {
    await blobs.put({
      key: blobKeyOf(ORGANIZATION, hash),
      bytes: new Uint8Array([1]),
    });
  }
  return blobs;
}

describe("PushMutationsCommandHandler", () => {
  it("looks up the blobs of a push together, ten at once at most, and applies its mutations in order", async () => {
    const hashes = Array.from({ length: 25 }, (_, index) => hashOf(index));
    const blobs = await holding(hashes);
    const sync = new RecordingSync();

    const pushed = await handlerOver(blobs, sync).execute(
      push(hashes.map((hash) => documentSave(hash))),
    );

    expect(blobs.mostAtOnce).toBe(10);
    expect(sync.order).toEqual(hashes.map((_, index) => index + 1));
    expect(pushed.results.map(({ status }) => status)).toEqual(
      hashes.map(() => "applied"),
    );
  });

  it("looks up each blob once, and none for a removed document", async () => {
    const blobs = await holding([hashOf(1)]);

    await handlerOver(blobs, new RecordingSync()).execute(
      push([
        documentSave(hashOf(1)),
        documentSave(hashOf(1)),
        documentSave(hashOf(2)),
        documentSave(hashOf(3), AT),
        documentSave(hashOf(2)),
      ]),
    );

    expect(blobs.lookups).toEqual([
      blobKeyOf(ORGANIZATION, hashOf(1)),
      blobKeyOf(ORGANIZATION, hashOf(2)),
    ]);
  });

  it("refuses each document whose blob is missing, and applies the others in their place", async () => {
    const blobs = await holding([hashOf(1)]);
    const sync = new RecordingSync();

    const pushed = await handlerOver(blobs, sync).execute(
      push([
        documentSave(hashOf(2)),
        documentSave(hashOf(1)),
        documentSave(hashOf(2)),
        documentSave(hashOf(3), AT),
        { id: "not a document" },
      ]),
    );

    expect(sync.order).toEqual([1, 2, 3, 4, 5]);
    expect(pushed.results).toEqual([
      { id: 1, status: "refused", code: "SYNC.BLOB_NOT_FOUND" },
      { id: 2, status: "applied", code: null },
      { id: 3, status: "refused", code: "SYNC.BLOB_NOT_FOUND" },
      { id: 4, status: "applied", code: null },
      { id: 5, status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
    ]);
  });
});
