import type {
  BlobInput,
  BlobStoreCapacity,
  BlobStorePort,
} from "./blob-store.port";

export class InMemoryBlobStoreAdapter implements BlobStorePort {
  readonly #blobs = new Map<string, Uint8Array>();

  #writable = true;

  #capacity: BlobStoreCapacity | null = null;

  public put({ key, bytes }: BlobInput): Promise<void> {
    if (!this.#blobs.has(key)) {
      this.#blobs.set(key, Uint8Array.from(bytes));
    }
    return Promise.resolve();
  }

  public get(key: string): Promise<Uint8Array | null> {
    const bytes = this.#blobs.get(key);
    return Promise.resolve(bytes === undefined ? null : Uint8Array.from(bytes));
  }

  public has(key: string): Promise<boolean> {
    return Promise.resolve(this.#blobs.has(key));
  }

  public delete(key: string): Promise<void> {
    this.#blobs.delete(key);
    return Promise.resolve();
  }

  public deletePrefix(prefix: string): Promise<void> {
    for (const key of this.keys()) {
      if (key.startsWith(`${prefix}/`)) {
        this.#blobs.delete(key);
      }
    }
    return Promise.resolve();
  }

  public ensureWritable(): Promise<void> {
    return this.#writable
      ? Promise.resolve()
      : Promise.reject(new Error("the blob store cannot be written"));
  }

  public capacity(): Promise<BlobStoreCapacity | null> {
    return Promise.resolve(this.#capacity);
  }

  public limitTo(capacity: BlobStoreCapacity): void {
    this.#capacity = capacity;
  }

  public async *list(): AsyncIterable<string> {
    yield* await Promise.resolve(this.keys());
  }

  public refuseWrites(): void {
    this.#writable = false;
  }

  public keys(): string[] {
    return [...this.#blobs.keys()];
  }
}
