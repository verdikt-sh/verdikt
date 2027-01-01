import { Injectable } from "@nestjs/common";
import type {
  StoredItem,
  TaskStorageSource,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

@Injectable()
export class TaskStorageSourceService {
  private known: TaskStorageSource | null = null;

  public get source(): TaskStorageSource | null {
    return this.known;
  }

  public register(source: TaskStorageSource): void {
    if (this.known !== null) {
      throw new Error("The tasks already say what they store");
    }
    this.known = source;
  }

  public async inUseAmong(
    items: readonly StoredItem[],
  ): Promise<ReadonlySet<string>> {
    const ids = [
      ...new Set(
        items.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
      ),
    ];
    if (ids.length === 0) {
      return new Set();
    }
    return this.known === null ? new Set(ids) : this.known.inUse(ids);
  }
}
