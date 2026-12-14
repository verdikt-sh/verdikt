export const BLOB_STORE_PORT = Symbol("BLOB_STORE_PORT");

export interface BlobInput {
  key: string;
  bytes: Uint8Array;
}

export interface BlobStoreCapacity {
  total: number;
  free: number;
}

export interface BlobStorePort {
  put(blob: BlobInput): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  has(key: string): Promise<boolean>;
  ensureWritable(): Promise<void>;
  capacity(): Promise<BlobStoreCapacity | null>;
  list(): AsyncIterable<string>;
}
