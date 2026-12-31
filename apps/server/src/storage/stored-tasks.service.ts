import { Injectable } from "@nestjs/common";

import type { StoredTask, StoredTasks } from "~/storage/domain/stored-task";

@Injectable()
export class StoredTasksService {
  #tasks: StoredTasks | null = null;

  public register(tasks: StoredTasks): void {
    this.#tasks = tasks;
  }

  public find(ids: readonly string[]): Promise<StoredTask[]> {
    if (this.#tasks === null) {
      throw new Error("no module registered the tasks");
    }
    return this.#tasks.find(ids);
  }
}
