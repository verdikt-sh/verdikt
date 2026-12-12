export const BLOB_STORE_PORT = Symbol("BLOB_STORE_PORT");

export interface BlobInput {
  key: string;
  bytes: Uint8Array;
}

export interface BlobStorePort {
  put(blob: BlobInput): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  has(key: string): Promise<boolean>;
  ensureWritable(): Promise<void>;
}
