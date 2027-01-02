import { describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { DocumentsService, HeldBlob } from "~/documents/documents.service";
import type { SyncPruneRepositoryPort } from "~/sync/database/sync-prune.repository.port";

import { DocumentBlobsService } from "./document-blobs.service";

function blobsOf({ unused, held }: { unused: string[]; held: string[] }) {
  const store = new Set(held);
  const looked: string[] = [];
  const service = new DocumentBlobsService(
    {
      listUnusedHashes: (organizationId: string) =>
        Promise.resolve(organizationId === "org-1" ? unused : []),
      whileUnused: async (
        { organizationId, hash }: HeldBlob,
        erase: () => Promise<void>,
      ) => {
        looked.push(hash);
        if (organizationId === "org-1" && unused.includes(hash)) {
          await erase();
        }
      },
    } as unknown as SyncPruneRepositoryPort,
    {
      hasBlob: ({ hash }: HeldBlob) => Promise.resolve(store.has(hash)),
      eraseBlob: ({ hash }: HeldBlob) => {
        store.delete(hash);
        return Promise.resolve();
      },
    } as unknown as DocumentsService,
    { organizationId: () => "org-1" } as AccountsService,
    {
      listReplaced: () => Promise.resolve([]),
      forget: () => Promise.resolve(null),
    },
  );
  return { service, store, looked };
}

describe("DocumentBlobsService", () => {
  it("erases every content no live document names, and locks nothing for one already gone", async () => {
    const { service, store, looked } = blobsOf({
      unused: ["pruned", "gone"],
      held: ["pruned", "live"],
    });

    await service.sweep();

    expect([...store]).toEqual(["live"]);
    expect(looked).toEqual(["pruned"]);
  });

  it("keeps a content a live document came to name meanwhile", async () => {
    const { service, store } = blobsOf({ unused: [], held: ["live"] });

    await service.eraseUnused("live");

    expect([...store]).toEqual(["live"]);
  });
});
