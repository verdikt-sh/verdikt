import { Injectable } from "@nestjs/common";
import type {
  ItemRef,
  RemovalHold,
  StoredTask,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";

@Injectable()
export class StoredTasksService {
  private readonly holds: RemovalHold[] = [];

  public constructor(private readonly tasks: TaskStorageSourceService) {}

  public holdRemovalWith(hold: RemovalHold): void {
    this.holds.push(hold);
  }

  public async tasksOf(
    ids: readonly (string | null)[],
  ): Promise<ReadonlyMap<string, StoredTask>> {
    const wanted = [...new Set(ids)].filter((id) => id !== null);
    if (wanted.length === 0) {
      return new Map();
    }
    const { source } = this.tasks;
    if (source === null) {
      throw new Error("Nothing tells the tasks of this device");
    }
    const tasks = await source.tasksOf(wanted);
    return new Map(tasks.map((task) => [task.id, task]));
  }

  public async isInUse(taskId: string | null): Promise<boolean> {
    if (taskId === null) {
      return false;
    }
    const inUse = await this.tasks.source?.inUse([taskId]);
    return inUse?.has(taskId) !== false;
  }

  public async removalHeldAmong(items: readonly ItemRef[]): Promise<ItemRef[]> {
    const kinds = Map.groupBy(items, ({ kind }) => kind);
    const held = await Promise.all(
      this.holds.map(async (hold) => {
        const asked = kinds.get(hold.kind) ?? [];
        if (asked.length === 0) {
          return [];
        }
        const ids = await hold.held(asked.map(({ id }) => id));
        return asked.filter(({ id }) => ids.has(id));
      }),
    );
    return [...new Set(held.flat())];
  }
}
