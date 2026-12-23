import { Injectable } from "@nestjs/common";
import { taskTitleOf } from "@repo/core/modules/task/domain/task/task.aggregate";

@Injectable()
export class TaskTitleDomainService {
  public free(title: string, taken: readonly string[]): string {
    const known = new Set(taken);
    const wanted = taskTitleOf(title);
    let candidate = wanted;
    for (let number = 2; known.has(candidate); number += 1) {
      const suffix = ` (${String(number)})`;
      candidate = `${taskTitleOf(wanted, suffix.length)}${suffix}`;
    }
    return candidate;
  }
}
