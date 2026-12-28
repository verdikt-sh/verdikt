import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import type { DocumentKind } from "@repo/server-contract/document-path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import type {
  VisibleDocument,
  DocumentRepositoryPort,
} from "~/documents/database/document.repository.port";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import { ReadDocumentQuery } from "~/documents/queries/read-document/read-document.query";
import { ReadDocumentQueryHandler } from "~/documents/queries/read-document/read-document.query-handler";

const HASH = "a".repeat(64);

const TEXT = new TextEncoder().encode("# Plan");

const NOT_TEXT = new Uint8Array([0, 255, 0]);

const NOT_FOUND = { code: "DOCUMENTS.NOT_FOUND" };

let store: InMemoryBlobStoreAdapter;

beforeEach(() => {
  store = new InMemoryBlobStoreAdapter();
});

function reading(path: string | null, kinds: readonly DocumentKind[]) {
  const document: VisibleDocument | null =
    path === null
      ? null
      : { id: "d1", path, contentHash: HASH, size: 6, updatedAt: new Date() };
  const visible = vi.fn(() => Promise.resolve(document));
  const handler = new ReadDocumentQueryHandler(
    { visible } as unknown as DocumentRepositoryPort,
    new BlobStoreService(store),
    { organizationId: () => "org-1" } as AccountsService,
    new LoggingService(new FakeLoggerAdapter()),
  );
  const read = handler.execute(
    new ReadDocumentQuery({ memberId: "lea", id: "d1", kinds: [...kinds] }),
  );
  return { read, visible };
}

describe("ReadDocumentQueryHandler", () => {
  it("reads the content of a document the member may see, in the organization", async () => {
    await store.put({ key: blobKeyOf("org-1", HASH), bytes: TEXT });

    const { read, visible } = reading("tasks/a/plan.md", ["markdown"]);

    await expect(read).resolves.toMatchObject({
      kind: "markdown",
      bytes: TEXT,
    });
    expect(visible).toHaveBeenCalledExactlyOnceWith({
      organizationId: "org-1",
      memberId: "lea",
      id: "d1",
    });
  });

  it.each([
    { path: "a/plan.md", kind: "markdown", served: "text/plain;charset=utf-8" },
    { path: "a/page.html", kind: "html", served: "text/plain;charset=utf-8" },
    { path: "a/shot.png", kind: "image", served: "image/png" },
    { path: "a/report.pdf", kind: "pdf", served: "application/pdf" },
    {
      path: "a/data.bin",
      kind: "other-file",
      served: "application/octet-stream",
    },
  ] as const)(
    "serves $path as $served, so no page runs as one of the server's",
    async ({ path, kind, served }) => {
      await store.put({ key: blobKeyOf("org-1", HASH), bytes: TEXT });

      await expect(reading(path, [kind]).read).resolves.toMatchObject({
        kind,
        mediaType: served,
      });
    },
  );

  it("never gives the content another organization keeps under the same hash", async () => {
    await store.put({ key: blobKeyOf("org-2", HASH), bytes: TEXT });

    await expect(
      reading("tasks/a/plan.md", ["markdown"]).read,
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it.each([
    { name: "the member may not see", path: null, bytes: TEXT },
    { name: "of a kind the app does not read", path: "a/x.pdf", bytes: TEXT },
    { name: "without a kind", path: "a/.env", bytes: TEXT },
    { name: "whose text is not text", path: "a/plan.md", bytes: NOT_TEXT },
  ])("says a document $name is not found", async ({ path, bytes }) => {
    await store.put({ key: blobKeyOf("org-1", HASH), bytes });

    await expect(reading(path, ["markdown"]).read).rejects.toMatchObject(
      NOT_FOUND,
    );
  });
});
