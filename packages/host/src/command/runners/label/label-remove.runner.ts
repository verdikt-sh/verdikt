import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { notFound } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  labelsOfTask,
  labelTyped,
  taskAsked,
} from "@repo/host/command/task-labels";
import { labelText } from "@repo/sdk/label";

export class LabelRemoveRunner implements CommandRunner<"label remove"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"label remove">): Promise<CommandPlan> {
    const task = await taskAsked(at, shared.task);
    const here = `--task ${shortIdOf(task.id)}`;
    const { labels } = await labelsOfTask(at, task);
    const removed = words.key.map((word) => {
      const { key } = labelTyped(word, "verdikt help label remove");
      const found = labels.find((label) => label.key === key);
      if (found === undefined) {
        throw notFound(
          `${quoted(task.title)} has no label ${quoted(key)}.`,
          `verdikt label show ${here}`,
        );
      }
      return found;
    });
    const byHand = removed.filter(({ origin }) => origin === "hand");
    const said = removed.map(labelText).join(", ");
    return {
      kind: "do",
      calls: [
        planned("label.set", {
          input: {
            taskId: task.id,
            set: [],
            remove: removed.map(({ key }) => key),
          },
          about: {
            title: task.title,
            id: task.id,
            question: "take a label off the task",
            detail: `Labels: ${said}`,
            byHand:
              byHand.length === 0
                ? null
                : `Set by hand: ${byHand.map(labelText).join(", ")}`,
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { taskId: task.id, removed: removed.map(({ key }) => key) },
          text: `Took ${said} off ${quoted(task.title)}. Undo: verdikt label set ${removed.map((label) => shellWord(labelText(label))).join(" ")} ${here}`,
        }),
    };
  }
}
