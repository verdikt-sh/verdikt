import { Inject, Injectable } from "@nestjs/common";
import type { DocumentSettings } from "@repo/server-contract/document-path";

import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  DOCUMENT_SETTINGS_REPOSITORY,
  type DocumentSettingsRepositoryPort,
} from "~/documents/database/document-settings.repository.port";
import { blobKeyOf } from "~/documents/domain/document/blob-key";

export interface HeldBlob {
  organizationId: string;
  hash: string;
}

@Injectable()
export class DocumentsService {
  public constructor(
    private readonly blobs: BlobStoreService,
    @Inject(DOCUMENT_SETTINGS_REPOSITORY)
    private readonly kept: DocumentSettingsRepositoryPort,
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
