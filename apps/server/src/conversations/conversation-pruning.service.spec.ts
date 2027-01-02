import { ClockService } from "@repo/core/modules/clock/clock.service";
import { describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { ConversationPruningService } from "~/conversations/conversation-pruning.service";
import type {
  ConversationPrune,
  CopiesTrim,
  FolderErasure,
  LeavingCopy,
  TrimmedCopy,
  ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import type { TrimmedChunk } from "~/conversations/domain/conversation-copy/trimmed-chunk";
import type { PruneLimits } from "~/storage/storage.service";

const ORGANIZATION = "org-1";

const NOW = new Date("2026-12-10T10:00:00.000Z");

const CHUNK_BYTES = 10;

interface KeptCopy {
  id: string;
  chunks: TrimmedChunk[];
}

class FakeCopies {
  public readonly prunes: ConversationPrune[] = [];

  public readonly trims: string[][] = [];

  public readonly refilled = new Set<string>();

  public readonly inUse = new Set<string>();

  public constructor(private readonly oldestFirst: KeptCopy[]) {}

  public countBytes(organizationId: string): Promise<number> {
    return Promise.resolve(
      organizationId === ORGANIZATION ? this.bytes() : Number.NaN,
    );
  }

  public listLeaving(prune: ConversationPrune): Promise<LeavingCopy[]> {
    this.prunes.push(prune);
    const leaving: LeavingCopy[] = [];
    let excess = this.excess(prune.limits);
    for (const { id: copyId, chunks } of this.oldestFirst) {
      if (excess > 0 && chunks.length > 0) {
        leaving.push({
          copyId,
          dated: "",
          newerBytes: String(excess),
          throughSeq: null,
        });
        excess -= chunks.length * CHUNK_BYTES;
      }
    }
    return Promise.resolve(leaving);
  }

  public findLeaving(prune: ConversationPrune) {
    this.prunes.push(prune);
    const excess = this.excess(prune.limits);
    return Promise.resolve({
      bytes: excess,
      count: excess > 0 ? 1 : 0,
      heldBytes: 0,
    });
  }

  public trim({ copies, prune, budget }: CopiesTrim): Promise<TrimmedCopy[]> {
    this.trims.push(copies.map(({ copyId }) => copyId));
    let needed = Math.min(this.excess(prune.limits), budget ?? Infinity);
    return Promise.resolve(
      copies.flatMap(({ copyId }) => {
        const copy = this.oldestFirst.find(({ id }) => id === copyId);
        if (copy === undefined || this.inUse.has(copyId) || needed <= 0) {
          return [];
        }
        const chunks = copy.chunks.splice(0, Math.ceil(needed / CHUNK_BYTES));
        needed -= chunks.length * CHUNK_BYTES;
        return [{ copyId, chunks, isEmptied: copy.chunks.length === 0 }];
      }),
    );
  }

  public listEmptied(): Promise<string[]> {
    return Promise.resolve(
      this.oldestFirst
        .filter(({ chunks }) => chunks.length === 0)
        .map(({ id }) => id),
    );
  }

  public askDeletionOfUnfinished(): Promise<void> {
    return Promise.resolve();
  }

  public listBeingDeleted(): Promise<string[]> {
    return Promise.resolve([]);
  }

  public async eraseEmptied({
    copyId,
    erase,
  }: FolderErasure): Promise<boolean> {
    if (this.refilled.has(copyId)) {
      return false;
    }
    await erase();
    return true;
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

  private excess({ keep, maxBytes }: PruneLimits): number {
    if (!keep) {
      return this.bytes();
    }
    return maxBytes === null ? 0 : Math.max(0, this.bytes() - maxBytes);
  }
}

class RefusingDeleteStore extends InMemoryBlobStoreAdapter {
  public refusals = 1;

  public override deletePrefix(prefix: string): Promise<void> {
    if (this.refusals > 0) {
      this.refusals -= 1;
      return Promise.reject(new Error("the disk is gone"));
    }
    return super.deletePrefix(prefix);
  }
}

function keyOf(copyId: string, seq: number): string {
  return `conversations/${ORGANIZATION}/${copyId}/${String(seq)}_hash${String(seq)}`;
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
      elapsed: () => 0,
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
  const limits: PruneLimits = {
    keep: true,
    maxAgeDays: null,
    maxBytes: 30,
    archivedBefore: null,
    grant: null,
  };

  it("previews with the query that prunes, for the organization, as of now", async () => {
    const { copies, pruning } = await pruningOf({ old: 4 });

    await expect(pruning.preview(limits)).resolves.toEqual({
      bytes: 10,
      count: 1,
      heldBytes: 0,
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

  it("looks at no copy when nothing has to leave", async () => {
    const { copies, pruning } = await pruningOf({ old: 1, mid: 1, late: 1 });

    await pruning.prune(limits);

    expect(copies.trims).toEqual([]);
    expect(copies.left()).toEqual({ old: [0], mid: [0], late: [0] });
  });

  it("chooses once what leaves, then trims it a hundred copies at a time", async () => {
    const { copies, pruning } = await pruningOf(
      Object.fromEntries(
        Array.from({ length: 250 }, (_, copy) => [`copy-${String(copy)}`, 1]),
      ),
    );

    await pruning.prune({ ...limits, keep: false });

    expect(copies.prunes).toHaveLength(1);
    expect(copies.trims.map((ids) => ids.length)).toEqual([100, 100, 50]);
    expect(store.keys()).toEqual([]);
  });

  it("stops after ten minutes, and goes on at the next prune", async () => {
    const { copies, pruning } = await pruningOf({ old: 3, late: 3 });
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValueOnce(AbortSignal.abort());

    await pruning.prune(limits);
    expect(timeout).toHaveBeenCalledWith(600_000);
    expect(copies.left()).toEqual({ old: [0, 1, 2], late: [0, 1, 2] });
    timeout.mockRestore();

    await pruning.prune(limits);
    expect(copies.left()).toEqual({ old: [], late: [0, 1, 2] });
  });

  it("leaves a copy in use to the next prune, and takes no other in its place", async () => {
    const { copies, pruning } = await pruningOf({ old: 1, mid: 3, late: 2 });
    copies.inUse.add("old");

    await pruning.prune(limits);

    expect(copies.trims).toEqual([["old", "mid"]]);
    expect(copies.left()).toEqual({ old: [0], mid: [], late: [0, 1] });
  });

  it("removes every copy of a kind that is not kept", async () => {
    const { copies, pruning } = await pruningOf({ old: 2, late: 2 });

    await pruning.prune({ ...limits, keep: false, maxBytes: null });

    expect(copies.left()).toEqual({ old: [], late: [] });
    expect(store.keys()).toEqual([]);
  });

  it("erases, the next time, the blobs a prune stopped half-way left behind", async () => {
    const { copies, pruning } = await pruningOf(
      { old: 3, late: 3 },
      new RefusingDeleteStore(),
    );
    await expect(pruning.prune(limits)).rejects.toThrow("could not be erased");
    expect(copies.left()).toEqual({ old: [], late: [0, 1, 2] });
    expect(store.keys()).toHaveLength(6);

    await pruning.prune(limits);

    expect(store.keys()).toEqual(blobsOf(copies.left()));
  });

  it("erases the chunks it trimmed when the copy it emptied took a new one meanwhile", async () => {
    const { copies, pruning } = await pruningOf({ old: 2, late: 3 });
    const arrived = keyOf("old", 7);
    await store.put({ key: arrived, bytes: new Uint8Array() });
    copies.refilled.add("old");

    await pruning.prune(limits);

    expect(store.keys().toSorted()).toEqual(
      [arrived, ...blobsOf(copies.left())].toSorted(),
    );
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

describe("ConversationPruningService.freeRoom", () => {
  const room = {
    downTo: 20,
    newestCopyId: "receiving",
    budget: null,
    grant: null,
    signal: null,
  };

  it("goes down to the size asked, by size alone, the copy being received last", async () => {
    const { copies, pruning } = await pruningOf({
      other: 2,
      late: 1,
      receiving: 3,
    });

    await expect(pruning.freeRoom(room)).resolves.toEqual({
      bytes: 40,
      count: 3,
      failures: [],
    });

    expect(copies.left()).toEqual({ other: [], late: [], receiving: [1, 2] });
    expect(store.keys()).toEqual(blobsOf(copies.left()));
    expect(copies.prunes).toEqual([
      {
        organizationId: ORGANIZATION,
        limits: {
          keep: true,
          maxAgeDays: null,
          maxBytes: 20,
          archivedBefore: null,
          grant: null,
        },
        now: NOW,
        newestCopyId: "receiving",
      },
    ]);
  });

  it("removes no more than its budget, over several copies if it must", async () => {
    const { copies, pruning } = await pruningOf({
      old: 1,
      mid: 3,
      receiving: 3,
    });

    await expect(
      pruning.freeRoom({ ...room, downTo: 10, budget: 2 * CHUNK_BYTES }),
    ).resolves.toEqual({ bytes: 20, count: 2, failures: [] });

    expect(copies.left()).toEqual({
      old: [],
      mid: [1, 2],
      receiving: [0, 1, 2],
    });
  });
});
