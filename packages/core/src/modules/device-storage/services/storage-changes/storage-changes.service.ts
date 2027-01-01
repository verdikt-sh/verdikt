import { Injectable } from "@nestjs/common";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import type { StorageVersions } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export interface WatchStorageInput {
  after: number;
}

export interface WatchStorageOptions {
  signal?: AbortSignal | undefined;
}

export interface WatchedStorage {
  versions: StorageVersions;
  next: number;
}

@Injectable()
export class StorageChangesService {
  private versions: StorageVersions = {
    overview: 0,
    items: 0,
    choices: 0,
    rules: 0,
    removals: 0,
    moves: 0,
  };
  private readonly stream = new VersionedStream<StorageVersions>({
    same: () => false,
  });

  public constructor() {
    this.stream.publish(this.versions);
  }

  public versionOf(part: keyof StorageVersions): number {
    return this.versions[part];
  }

  public listed(): string {
    const { overview: _sizes, ...listed } = this.versions;
    return JSON.stringify(listed);
  }

  public changed(part: keyof StorageVersions): void {
    this.versions = { ...this.versions, [part]: this.versions[part] + 1 };
    this.stream.publish(this.versions);
  }

  public async *watch(
    { after }: WatchStorageInput,
    { signal }: WatchStorageOptions,
  ): AsyncGenerator<WatchedStorage> {
    for await (const { value, next } of this.stream.changes({
      after,
      signal,
    })) {
      yield { versions: value, next };
    }
  }
}
