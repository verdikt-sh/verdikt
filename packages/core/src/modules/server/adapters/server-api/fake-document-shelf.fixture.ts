import { refused } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type {
  DocumentContent,
  PutDocumentRefusal,
  ReadDocumentRefusal,
  ServerAnswer,
  ServerDocument,
  SyncChange,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { DocumentUpload } from "@repo/core/modules/server/domain/server/server-call.types";
import {
  documentContentHash,
  isDocumentText,
} from "@repo/server-contract/document-content";
import {
  type DocumentSettings,
  documentKindOf,
  isTextDocumentKind,
  LEGACY_DOCUMENT_SETTINGS,
  sharingOf,
} from "@repo/server-contract/document-path";
import { z } from "zod";

export type FakeDocumentRows = (orgId: string | null) => SyncChange["row"][];

const shelvedRowSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  path: z.string(),
  contentHash: z.string(),
  size: z.number(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});

type ShelvedRow = z.infer<typeof shelvedRowSchema>;

const DOCUMENT_GONE = refused("document-gone");

export class FakeDocumentShelf {
  private readonly blobs = new Map<string, Uint8Array>();

  public constructor(private readonly rows: FakeDocumentRows) {}

  public async put({
    orgId,
    upload: { hash, kind, bytes },
    settings,
  }: {
    orgId: string | null;
    upload: DocumentUpload;
    settings: DocumentSettings | null;
  }): Promise<ServerAnswer<null, PutDocumentRefusal>> {
    if ((await documentContentHash(bytes)) !== hash) {
      return refused("hash-mismatch");
    }
    const sharing =
      settings === null
        ? sharingOf("markdown", bytes.length, LEGACY_DOCUMENT_SETTINGS)
        : sharingOf(kind, bytes.length, settings);
    if (sharing !== "shared") {
      return refused(
        sharing.notShared === "kind" ? "kind-not-kept" : "too-large",
      );
    }
    if (
      (settings === null || isTextDocumentKind(kind)) &&
      !isDocumentText(bytes)
    ) {
      return refused("not-text");
    }
    this.blobs.set(this.keyOf(orgId, hash), Uint8Array.from(bytes));
    return { ok: true, value: null };
  }

  public has(orgId: string | null, hash: string): boolean {
    return this.blobs.has(this.keyOf(orgId, hash));
  }

  public list(orgId: string | null, taskId: string): ServerDocument[] {
    return this.liveRows(orgId)
      .filter((row) => row.taskId === taskId)
      .map(({ id, path, contentHash, size, updatedAt }) => ({
        id,
        path,
        contentHash,
        size,
        updatedAt,
      }));
  }

  public read(
    orgId: string | null,
    id: string,
  ): ServerAnswer<DocumentContent, ReadDocumentRefusal> {
    const row = this.liveRows(orgId).find((known) => known.id === id);
    const kind = row === undefined ? null : documentKindOf(row.path);
    const bytes =
      row === undefined
        ? undefined
        : this.blobs.get(this.keyOf(orgId, row.contentHash));
    if (kind === null || bytes === undefined) {
      return DOCUMENT_GONE;
    }
    return { ok: true, value: { kind, bytes: Uint8Array.from(bytes) } };
  }

  private liveRows(orgId: string | null): ShelvedRow[] {
    return this.rows(orgId).flatMap((row) => {
      const parsed = shelvedRowSchema.safeParse(row);
      return parsed.success && parsed.data.deletedAt === null
        ? [parsed.data]
        : [];
    });
  }

  private keyOf(orgId: string | null, hash: string): string {
    return `${orgId ?? ""}/${hash}`;
  }
}
