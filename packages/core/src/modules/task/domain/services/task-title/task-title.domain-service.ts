import { Injectable } from "@nestjs/common";
import { titleOf } from "@repo/core/libs/text/title";

@Injectable()
export class TaskTitleDomainService {
  public free(title: string, taken: readonly string[]): string {
    const known = new Set(taken);
    const wanted = titleOf(title);
    let candidate = wanted;
    for (let number = 2; known.has(candidate); number += 1) {
      const suffix = ` (${String(number)})`;
      candidate = `${titleOf(wanted, suffix.length)}${suffix}`;
    }
    return candidate;
  }
}
