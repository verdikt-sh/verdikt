import { Injectable } from "@nestjs/common";
import type { DocumentSettings } from "@repo/server-contract/document-path";

import { BlobStoreService } from "~/blob-store/blob-store.service";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { blobKeyOf } from "~/documents/domain/document/blob-key";

export interface HeldBlob {
  organizationId: string;
  hash: string;
}

@Injectable()
export class DocumentsService {
  public constructor(
    private readonly blobs: BlobStoreService,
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
}
