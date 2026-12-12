import { Inject, Injectable } from "@nestjs/common";
import type { DocumentSettings } from "@repo/server-contract/document-path";

import {
  BLOB_STORE_PORT,
  type BlobStorePort,
} from "~/documents/adapters/blob-store/blob-store.port";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { blobKeyOf } from "~/documents/domain/document/blob-key";

export interface HeldBlob {
  organizationId: string;
  hash: string;
}

@Injectable()
export class DocumentsService {
  public constructor(
    @Inject(BLOB_STORE_PORT) private readonly blobs: BlobStorePort,
    private readonly kept: DocumentSettingsRepository,
  ) {}

  public settings(): Promise<DocumentSettings> {
    return this.kept.read();
  }

  public hasBlob({ organizationId, hash }: HeldBlob): Promise<boolean> {
    return this.blobs.has(blobKeyOf(organizationId, hash));
  }

  public eraseBlob({ organizationId, hash }: HeldBlob): Promise<void> {
    return this.blobs.delete(blobKeyOf(organizationId, hash));
  }

  public ensureBlobStore(): Promise<void> {
    return this.blobs.ensureWritable();
  }
}
