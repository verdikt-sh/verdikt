import type { RunnerPlace } from "@repo/host/command/command-plan";
import { notFound } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { labelTyped } from "@repo/host/command/task-labels";
import type { UsedLabel } from "@repo/sdk";
import { labelText, sameLabel } from "@repo/sdk/label";

export function tasksSaid(count: number): string {
  return count === 1 ? "1 task" : `${String(count)} tasks`;
}

export class UsedLabels {
  public constructor(private readonly labels: readonly UsedLabel[]) {}

  public find(word: string): UsedLabel | null {
    const label = labelTyped(word, "verdikt label list");
    return this.labels.find((used) => sameLabel(used.label, label)) ?? null;
  }

  public named(word: string): UsedLabel {
    const found = this.find(word);
    if (found === null) {
      throw notFound(
        `No task has the label ${quoted(labelText(labelTyped(word, "verdikt label list")))}.`,
        "verdikt label list",
      );
    }
    return found;
  }
}

export async function usedLabelsIn(
  { host }: Pick<RunnerPlace, "host">,
  orgId: string | null,
): Promise<UsedLabels> {
  return new UsedLabels((await host.label.used({ orgId })).labels);
}
