import { Injectable } from "@nestjs/common";
import type { UsedLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { type Label, labelIdentity, labelText } from "@repo/sdk/label";

function mostUsedFirst(one: UsedLabel, other: UsedLabel): number {
  return (
    other.tasks - one.tasks ||
    labelText(one.label).localeCompare(labelText(other.label), "en")
  );
}

function addedUp(
  counts: readonly UsedLabel[],
  sameLabel: (label: Label) => string,
): UsedLabel[] {
  const added = new Map<string, UsedLabel>();
  for (const { label, tasks } of counts) {
    const known = added.get(sameLabel(label));
    added.set(sameLabel(label), {
      label: known?.label ?? label,
      tasks: (known?.tasks ?? 0) + tasks,
    });
  }
  return [...added.values()].toSorted(mostUsedFirst);
}

@Injectable()
export class UsedLabelsDomainService {
  public ranked(carried: readonly Label[]): UsedLabel[] {
    return addedUp(
      addedUp(
        carried.map(({ key, value }) => ({ label: { key, value }, tasks: 1 })),
        labelText,
      ),
      labelIdentity,
    );
  }
}
