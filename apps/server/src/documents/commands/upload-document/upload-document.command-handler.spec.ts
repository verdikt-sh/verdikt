import { documentContentHash } from "@repo/server-contract/document-content";
import type {
  DocumentKind,
  DocumentSettings,
} from "@repo/server-contract/document-path";
import { SERVER_ERROR_CODES } from "@repo/server-contract/errors";
import { describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { InMemoryBlobStoreAdapter } from "~/blob-store/adapters/blob-store/in-memory-blob-store.adapter";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import type { DocumentSettingsRepositoryPort } from "~/documents/database/document-settings.repository.port";
import { blobKeyOf } from "~/documents/domain/document/blob-key";

import { UploadDocumentCommand } from "./upload-document.command";
import { UploadDocumentCommandHandler } from "./upload-document.command-handler";

const ORGANIZATION = "0195f0c4-5b7a-7000-8000-000000000001";
const MIB = 1024 * 1024;
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0xfe]);

function serverWith(settings: DocumentSettings | null): {
  handler: UploadDocumentCommandHandler;
  blobs: InMemoryBlobStoreAdapter;
} {
  const blobs = new InMemoryBlobStoreAdapter();
  const kept = {
    read: () =>
      Promise.resolve(
        settings ?? {
          keptKinds: ["markdown", "html", "image", "pdf"],
          maxBytes: 25 * MIB,
        },
      ),
  } as unknown as DocumentSettingsRepositoryPort;
  const accounts = {
    organizationId: () => ORGANIZATION,
  } as unknown as AccountsService;
  return {
    handler: new UploadDocumentCommandHandler(
      new BlobStoreService(blobs),
      accounts,
      kept,
    ),
    blobs,
  };
}

async function upload(
  bytes: Uint8Array,
  kind: DocumentKind | null,
): Promise<UploadDocumentCommand> {
  return new UploadDocumentCommand({
    hash: await documentContentHash(bytes),
    bytes,
    kind,
  });
}

describe("UploadDocumentCommandHandler", () => {
  it("keeps a PDF under the default settings, bytes and all", async () => {
    const { handler, blobs } = serverWith(null);

    await expect(handler.execute(await upload(PDF, "pdf"))).resolves.toEqual({
      stored: true,
    });
    await expect(
      blobs.get(blobKeyOf(ORGANIZATION, await documentContentHash(PDF))),
    ).resolves.toEqual(PDF);
  });

  it("refuses a kind the settings of the server do not keep", async () => {
    const { handler } = serverWith({
      keptKinds: ["markdown", "html", "image"],
      maxBytes: 25 * MIB,
    });

    await expect(
      handler.execute(await upload(PDF, "pdf")),
    ).rejects.toMatchObject({
      code: SERVER_ERROR_CODES.DOCUMENTS_KIND_NOT_KEPT,
    });
  });

  it("refuses a document one byte larger than the settings keep", async () => {
    const { handler } = serverWith({
      keptKinds: ["markdown", "pdf"],
      maxBytes: PDF.byteLength - 1,
    });

    await expect(
      handler.execute(await upload(PDF, "pdf")),
    ).rejects.toMatchObject({ code: SERVER_ERROR_CODES.DOCUMENTS_TOO_LARGE });
  });

  it("still refuses Markdown that is not UTF-8 text", async () => {
    const { handler } = serverWith(null);

    await expect(
      handler.execute(await upload(PDF, "markdown")),
    ).rejects.toMatchObject({ code: SERVER_ERROR_CODES.DOCUMENTS_NOT_TEXT });
  });

  describe("for an app that names no kind", () => {
    it("keeps UTF-8 text, as it always did", async () => {
      const { handler } = serverWith(null);

      await expect(
        handler.execute(await upload(new TextEncoder().encode("# Plan"), null)),
      ).resolves.toEqual({ stored: true });
    });

    it("refuses bytes that are not text", async () => {
      const { handler } = serverWith(null);

      await expect(
        handler.execute(await upload(PDF, null)),
      ).rejects.toMatchObject({ code: SERVER_ERROR_CODES.DOCUMENTS_NOT_TEXT });
    });

    it("refuses text larger than 5 MiB", async () => {
      const { handler } = serverWith(null);
      const big = new Uint8Array(5 * MIB + 1).fill(0x61);

      await expect(
        handler.execute(await upload(big, null)),
      ).rejects.toMatchObject({ code: SERVER_ERROR_CODES.DOCUMENTS_TOO_LARGE });
    });
  });
});
