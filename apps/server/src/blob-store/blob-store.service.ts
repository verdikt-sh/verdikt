import { Inject, Injectable } from "@nestjs/common";

import {
  BLOB_STORE_PORT,
  type BlobInput,
  type BlobStoreCapacity,
  type BlobStorePort,
} from "~/blob-store/adapters/blob-store/blob-store.port";

@Injectable()
export class BlobStoreService {
  public constructor(
    @Inject(BLOB_STORE_PORT) private readonly store: BlobStorePort,
  ) {}

  public put(blob: BlobInput): Promise<void> {
    return this.store.put(blob);
  }

  public get(key: string): Promise<Uint8Array | null> {
    return this.store.get(key);
  }

  public has(key: string): Promise<boolean> {
    return this.store.has(key);
  }

  public delete(key: string): Promise<void> {
    return this.store.delete(key);
  }

  public deletePrefix(prefix: string): Promise<void> {
    return this.store.deletePrefix(prefix);
  }

  public capacity(): Promise<BlobStoreCapacity | null> {
    return this.store.capacity();
  }

  public ensureWritable(): Promise<void> {
    return this.store.ensureWritable();
  }
}
