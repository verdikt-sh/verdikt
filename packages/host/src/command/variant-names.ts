import type { RunnerPlace } from "@repo/host/command/command-plan";
import {
  type CommandRefusal,
  mistyped,
} from "@repo/host/command/command-refusal";
import type { SharedGiven } from "@repo/host/command/command-words";
import {
  type NamedObject,
  objectNamed,
  shortIdOf,
} from "@repo/host/command/object-names";
import type { SubStep } from "@repo/sdk";
import { variantDirIn, variantStepDirOf } from "@repo/sdk/variant-path";

export interface NamedVariants {
  readonly task: NamedObject;
  readonly dirs: readonly string[];
}

export interface NamedVariantStep extends NamedObject {
  readonly labels: ReadonlyMap<string, string>;
}

export function runsLine(taskId: string): string {
  return `verdikt run show --task ${shortIdOf(taskId)}`;
}

function noVariant(taskId: string): CommandRefusal {
  return mistyped("This task has no variant.", runsLine(taskId));
}

function variantsOf({ stepId, variants }: SubStep): NamedObject[] {
  return (variants ?? []).flatMap(({ label, dir }) =>
    dir === null
      ? []
      : [{ id: dir, title: `${stepId}/${label}`, also: [label] }],
  );
}

export class VariantNames {
  public constructor(private readonly at: RunnerPlace) {}

  public async find(
    words: readonly string[],
    shared: SharedGiven,
  ): Promise<NamedVariants> {
    const task = await this.taskOf(shared);
    const known = await this.of(task.id);
    if (known.length === 0) {
      throw noVariant(task.id);
    }
    return {
      task,
      dirs: words.map(
        (word) =>
          objectNamed(word, {
            kind: "variant",
            list: runsLine(task.id),
            objects: known,
          }).id,
      ),
    };
  }

  public async step(
    word: string,
    shared: SharedGiven,
  ): Promise<{ task: NamedObject; step: NamedVariantStep }> {
    const task = await this.taskOf(shared);
    const known = await this.of(task.id);
    if (known.length === 0) {
      throw noVariant(task.id);
    }
    const steps = new Map<string, NamedVariantStep>();
    for (const { id, title, also = [] } of known) {
      const dir = variantDirIn(id);
      if (dir === null) {
        continue;
      }
      const label = also[0] ?? dir.slug;
      const place = variantStepDirOf(dir);
      const stepId = title.slice(0, -(label.length + 1));
      const before = steps.get(stepId);
      if (before === undefined || before.id === place) {
        steps.set(stepId, {
          id: place,
          title: stepId,
          labels: new Map([...(before?.labels ?? []), [dir.slug, label]]),
        });
      }
    }
    return {
      task,
      step: objectNamed(word, {
        kind: "step with variants",
        list: runsLine(task.id),
        objects: [...steps.values()],
      }),
    };
  }

  private taskOf({ task }: SharedGiven): Promise<NamedObject> {
    const { names } = this.at;
    return task === null ? names.own("task") : names.find("task", task);
  }

  private async of(taskId: string): Promise<NamedObject[]> {
    const { runs } = await this.at.host.flow.taskRuns({ taskIds: [taskId] });
    const known = new Map<string, NamedObject>();
    for (const { steps } of runs.toSorted(
      (left, right) => right.number - left.number,
    )) {
      const variants = steps
        .toReversed()
        .flatMap((step) => [
          ...variantsOf(step),
          ...(step.sub?.steps ?? []).flatMap(variantsOf),
        ]);
      for (const variant of variants) {
        if (!known.has(variant.title)) {
          known.set(variant.title, variant);
        }
      }
    }
    return [...known.values()];
  }
}
