import { ClockService } from "@repo/core/modules/clock/clock.service";
import { beforeEach, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import type {
  ConversationPrune,
  CopyTrim,
  ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import type { TrimmedChunk } from "~/conversations/domain/conversation-copy/trimmed-chunk";
import type { StorageLimits, StoragePolicy } from "~/storage/storage.service";

const ORGANIZATION = "org-1";

const NOW = new Date("2026-12-10T10:00:00.000Z");

const CHUNK_BYTES = 10;

interface KeptCopy {
  id: string;
  chunks: TrimmedChunk[];
}

class FakeCopies {
  public readonly prunes: ConversationPrune[] = [];

  public readonly trims: string[] = [];

  public readonly refilled = new Set<string>();

  public readonly trimmedElsewhere = new Set<string>();

  public constructor(private readonly oldestFirst: KeptCopy[]) {}

  public countBytes(organizationId: string): Promise<number> {
    return Promise.resolve(
      organizationId === ORGANIZATION ? this.bytes() : Number.NaN,
    );
  }

  public listOldest(prune: ConversationPrune): Promise<string[]> {
    this.prunes.push(prune);
    const ids = this.oldestFirst
      .filter(({ chunks }) => chunks.length > 0)
      .map(({ id }) => id);
    return Promise.resolve([
      ...ids.filter((id) => id !== prune.newestCopyId),
      ...ids.filter((id) => id === prune.newestCopyId),
    ]);
  }

  public findLeaving(prune: ConversationPrune) {
    this.prunes.push(prune);
    const excess = this.excess(prune.limits);
    return Promise.resolve({ bytes: excess, count: excess > 0 ? 1 : 0 });
  }

  public trim({ copyId, prune, budget }: CopyTrim): Promise<TrimmedChunk[]> {
    this.trims.push(copyId);
    const copy = this.trimmedElsewhere.has(copyId)
      ? undefined
      : this.oldestFirst.find(({ id }) => id === copyId);
    const needed = Math.min(this.excess(prune.limits), budget ?? Infinity);
    return Promise.resolve(
      copy?.chunks.splice(0, Math.ceil(needed / CHUNK_BYTES)) ?? [],
    );
  }

  public listEmptied(): Promise<string[]> {
    return Promise.resolve(
      this.oldestFirst
        .filter(({ chunks }) => chunks.length === 0)
        .map(({ id }) => id),
    );
  }

  public listBeingDeleted(): Promise<string[]> {
    return Promise.resolve([]);
  }

  public async whileEmpty(
    copyId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    if (!this.refilled.has(copyId)) {
      await work();
    }
  }

  public left(): Record<string, number[]> {
    return Object.fromEntries(
      this.oldestFirst.map(({ id, chunks }) => [
        id,
        chunks.map(({ seq }) => seq),
      ]),
    );
  }

  private bytes(): number {
    return (
      this.oldestFirst.flatMap(({ chunks }) => chunks).length * CHUNK_BYTES
    );
  }

  private excess({ keep, maxBytes }: StorageLimits): number {
    if (!keep) {
      return this.bytes();
    }
    return maxBytes === null ? 0 : Math.max(0, this.bytes() - maxBytes);
  }
}

class RefusingDeleteStore extends InMemoryBlobStoreAdapter {
  public refusals = 1;

  public override delete(key: string): Promise<void> {
    if (this.refusals > 0) {
      this.refusals -= 1;
      return Promise.reject(new Error("the disk is gone"));
    }
    return super.delete(key);
  }
}

function keyOf(copyId: string, seq: number): string {
  return `conversations/${ORGANIZATION}/${copyId}/${String(seq)}_hash${String(seq)}`;
}

function policyOf(changes: Partial<StoragePolicy>): StoragePolicy {
  return {
    kind: "conversations",
    keep: true,
    maxAgeDays: null,
    maxBytes: null,
    revision: 1,
    confirmed: true,
    ...changes,
  };
}

let store: InMemoryBlobStoreAdapter;

async function pruningOf(
  sizes: Record<string, number>,
  blobs: InMemoryBlobStoreAdapter = new InMemoryBlobStoreAdapter(),
) {
  store = blobs;
  const kept = Object.entries(sizes).map(([id, count]) => ({
    id,
    chunks: Array.from({ length: count }, (_, seq) => ({
      seq,
      hash: `hash${String(seq)}`,
      size: CHUNK_BYTES,
    })),
  }));
  for (const { id, chunks } of kept) {
    for (const { seq } of chunks) {
      await store.put({ key: keyOf(id, seq), bytes: new Uint8Array() });
    }
  }
  const copies = new FakeCopies(kept);
  const pruning = new ConversationPruningService(
    copies as unknown as ConversationPruningRepositoryPort,
    new BlobStoreService(store),
    { organizationId: () => ORGANIZATION } as AccountsService,
    new ClockService({
      now: () => NOW,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
  );
  return { copies, pruning };
}

function blobsOf(left: Record<string, number[]>): string[] {
  return Object.entries(left).flatMap(([id, seqs]) =>
    seqs.map((seq) => keyOf(id, seq)),
  );
}

describe("ConversationPruningService.prune", () => {
  const limits = { keep: true, maxAgeDays: null, maxBytes: 30 };

  it("previews with the query that prunes, for the organization, as of now", async () => {
    const { copies, pruning } = await pruningOf({ old: 4 });

    await expect(pruning.preview(limits)).resolves.toEqual({
      bytes: 10,
      count: 1,
    });
    await pruning.prune(limits);

    const prune = {
      organizationId: ORGANIZATION,
      limits,
      now: NOW,
      newestCopyId: null,
    };
    expect(copies.prunes.length).toBeGreaterThan(1);
    for (const asked of copies.prunes) {
      expect(asked).toEqual(prune);
    }
  });

  it("removes the oldest chunks with their blobs until the rest fits, and leaves the newer copies alone", async () => {
    const { copies, pruning } = await pruningOf({ old: 3, mid: 3, late: 2 });

    await pruning.prune(limits);

    expect(copies.left()).toEqual({ old: [], mid: [2], late: [0, 1] });
    expect(store.keys()).toEqual(blobsOf(copies.left()));
  });

  it("stops looking at copies once nothing more has to leave", async () => {
    const { copies, pruning } = await pruningOf({ old: 1, mid: 1, late: 1 });

    await pruning.prune(limits);

    expect(copies.trims).toEqual(["old"]);
    expect(copies.left()).toEqual({ old: [0], mid: [0], late: [0] });
  });

  it("goes on to the next copy when one had nothing left to remove while others still have", async () => {
    const { copies, pruning } = await pruningOf({ old: 1, mid: 2, late: 2 });
    copies.trimmedElsewhere.add("old");

    await pruning.prune(limits);

    expect(copies.trims).toEqual(["old", "mid", "late"]);
    expect(copies.left()).toEqual({ old: [0], mid: [], late: [0, 1] });
  });

  it("removes every copy of a kind that is not kept", async () => {
    const { copies, pruning } = await pruningOf({ old: 2, late: 2 });

    await pruning.prune({ keep: false, maxAgeDays: null, maxBytes: null });

    expect(copies.left()).toEqual({ old: [], late: [] });
    expect(store.keys()).toEqual([]);
  });

  it("erases, the next time, the blobs a prune stopped half-way left behind", async () => {
    const { copies, pruning } = await pruningOf(
      { old: 3, late: 3 },
      new RefusingDeleteStore(),
    );
    await expect(pruning.prune(limits)).rejects.toThrow("the disk is gone");
    expect(copies.left()).toEqual({ old: [], late: [0, 1, 2] });
    expect(store.keys()).toHaveLength(6);

    await pruning.prune(limits);

    expect(store.keys()).toEqual(blobsOf(copies.left()));
  });

  it("keeps the blobs of an emptied copy that takes a chunk again meanwhile", async () => {
    const { copies, pruning } = await pruningOf({ emptied: 0, late: 1 });
    const arrived = keyOf("emptied", 7);
    await store.put({ key: arrived, bytes: new Uint8Array() });
    copies.refilled.add("emptied");

    await pruning.prune(limits);
    expect(store.keys()).toContain(arrived);

    copies.refilled.clear();
    await pruning.prune(limits);
    expect(store.keys()).toEqual([keyOf("late", 0)]);
  });
});

describe("ConversationPruningService.makeRoom", () => {
  let arrived: { copyId: string; storedSize: number };

  beforeEach(() => {
    arrived = { copyId: "receiving", storedSize: CHUNK_BYTES };
  });

  it.each([
    ["there is no limit", null],
    ["the conversations reach the limit without passing it", 40],
  ])("removes nothing when %s", async (_name, maxBytes) => {
    const { copies, pruning } = await pruningOf({ receiving: 2, other: 2 });

    await pruning.makeRoom({ ...arrived, policy: policyOf({ maxBytes }) });

    expect(copies.trims).toEqual([]);
    expect(store.keys()).toHaveLength(4);
  });

  it("goes back under a confirmed limit, whatever arrived, and takes the copy being received last", async () => {
    const { copies, pruning } = await pruningOf({
      receiving: 3,
      other: 2,
      late: 1,
    });

    await pruning.makeRoom({ ...arrived, policy: policyOf({ maxBytes: 20 }) });

    expect(copies.left()).toEqual({ receiving: [1, 2], other: [], late: [] });
    expect(copies.trims).toEqual(["other", "late", "receiving"]);
    expect(store.keys()).toEqual(blobsOf(copies.left()));
    expect(copies.prunes[0]).toEqual({
      organizationId: ORGANIZATION,
      limits: { keep: true, maxAgeDays: null, maxBytes: 20 },
      now: NOW,
      newestCopyId: "receiving",
    });
  });

  it("stops at the copy that brings it back under the limit", async () => {
    const { copies, pruning } = await pruningOf({
      old: 2,
      other: 2,
      receiving: 1,
    });

    await pruning.makeRoom({ ...arrived, policy: policyOf({ maxBytes: 30 }) });

    expect(copies.trims).toEqual(["old"]);
  });

  it("removes, under a limit nobody confirmed, only as much as what arrived, over several copies if it must", async () => {
    const { copies, pruning } = await pruningOf({
      old: 1,
      mid: 3,
      receiving: 3,
    });

    await pruning.makeRoom({
      copyId: "receiving",
      storedSize: 2 * CHUNK_BYTES,
      policy: policyOf({ maxBytes: 10, confirmed: false }),
    });

    expect(copies.left()).toEqual({
      old: [],
      mid: [1, 2],
      receiving: [0, 1, 2],
    });
    expect(copies.trims).toEqual(["old", "mid"]);
  });

  it("deletes nothing for an age nobody confirmed", async () => {
    const { copies, pruning } = await pruningOf({ old: 2, receiving: 2 });

    await pruning.makeRoom({
      ...arrived,
      policy: policyOf({ maxAgeDays: 1, maxBytes: 30, confirmed: false }),
    });

    expect(copies.prunes[0]?.limits.maxAgeDays).toBeNull();
    expect(copies.left()).toEqual({ old: [1], receiving: [0, 1] });
  });
});
