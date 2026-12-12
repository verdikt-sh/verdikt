import type { BlobInput, BlobStorePort } from "./blob-store.port";

export class InMemoryBlobStoreAdapter implements BlobStorePort {
  readonly #blobs = new Map<string, Uint8Array>();

  #writable = true;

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

  public ensureWritable(): Promise<void> {
    return this.#writable
      ? Promise.resolve()
      : Promise.reject(new Error("the blob store cannot be written"));
  }

  public refuseWrites(): void {
    this.#writable = false;
  }

  public keys(): string[] {
    return [...this.#blobs.keys()];
  }
}
