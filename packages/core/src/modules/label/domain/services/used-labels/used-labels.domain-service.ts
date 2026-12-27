import { Injectable } from "@nestjs/common";
import type { UsedLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { labelIdentity, labelText } from "@repo/sdk/label";

function mostUsedFirst(one: UsedLabel, other: UsedLabel): number {
  return (
    other.tasks - one.tasks ||
    labelText(one.label).localeCompare(labelText(other.label), "en")
  );
}

@Injectable()
export class UsedLabelsDomainService {
  public ranked(spellings: readonly UsedLabel[]): UsedLabel[] {
    const used = new Map<string, UsedLabel>();
    for (const { label, tasks } of spellings.toSorted(mostUsedFirst)) {
      const identity = labelIdentity(label);
      const known = used.get(identity);
      used.set(identity, {
        label: known?.label ?? label,
        tasks: (known?.tasks ?? 0) + tasks,
      });
    }
    return [...used.values()].toSorted(mostUsedFirst);
  }
}
