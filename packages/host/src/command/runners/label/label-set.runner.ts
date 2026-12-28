import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  labelsOfTask,
  labelsTyped,
  taskAsked,
} from "@repo/host/command/task-labels";
import { type Label, labelText } from "@repo/sdk/label";

const HELP = "verdikt help label set";

function undoOf(
  taskId: string,
  { set, before }: { set: readonly Label[]; before: readonly Label[] },
): string {
  const task = `--task ${shortIdOf(taskId)}`;
  const held = new Map(before.map((label) => [label.key, label]));
  const replaced = set.flatMap(({ key }) => held.get(key) ?? []);
  const added = set.filter(({ key }) => !held.has(key));
  return [
    ...(replaced.length === 0
      ? []
      : [
          `verdikt label set ${replaced.map((label) => shellWord(labelText(label))).join(" ")} ${task}`,
        ]),
    ...(added.length === 0
      ? []
      : [
          `verdikt label remove ${added.map(({ key }) => shellWord(key)).join(" ")} ${task}`,
        ]),
  ].join(", then ");
}

function replacedBy(set: readonly Label[], before: readonly Label[]): Label[] {
  return before.flatMap(({ key, value }) => {
    const now = set.find((label) => label.key === key);
    return now === undefined || now.value === value ? [] : [{ key, value }];
  });
}

export class LabelSetRunner implements CommandRunner<"label set"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"label set">): Promise<CommandPlan> {
    const set = labelsTyped(words.label, HELP);
    const task = await taskAsked(at, shared.task);
    const { labels: before } = await labelsOfTask(at, task);
    const replaced = replacedBy(set, before);
    const said = set
      .map((label) => {
        const old = replaced.find(({ key }) => key === label.key);
        return old === undefined
          ? labelText(label)
          : `${labelText(label)} (was ${labelText(old)})`;
      })
      .join(", ");
    return {
      kind: "do",
      calls: [
        planned("label.set", {
          input: { taskId: task.id, set, remove: [] },
          about: { title: task.title, id: task.id, detail: `Labels: ${said}` },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { taskId: task.id, set, replaced },
          text: `Labelled ${quoted(task.title)} ${said}. Undo: ${undoOf(task.id, { set, before })}`,
        }),
    };
  }
}
