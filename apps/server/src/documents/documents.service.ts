import { Injectable } from "@nestjs/common";

import { BlobStoreService } from "~/blob-store/blob-store.service";
import { blobKeyOf } from "~/documents/domain/document/blob-key";

export interface HeldBlob {
  organizationId: string;
  hash: string;
}

@Injectable()
export class DocumentsService {
  public constructor(private readonly blobs: BlobStoreService) {}

  public hasBlob({ organizationId, hash }: HeldBlob): Promise<boolean> {
    return this.blobs.has(blobKeyOf(organizationId, hash));
  }
}
