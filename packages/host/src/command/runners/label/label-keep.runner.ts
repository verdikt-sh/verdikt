import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { notFound } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  labelsOfTask,
  labelTyped,
  taskAsked,
} from "@repo/host/command/task-labels";
import { labelText } from "@repo/sdk/label";

export class LabelKeepRunner implements CommandRunner<"label keep"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"label keep">): Promise<CommandPlan> {
    const { key } = labelTyped(words.key, "verdikt help label keep");
    const task = await taskAsked(at, shared.task);
    const { found } = await labelsOfTask(at, task);
    const other = found.find((label) => label.key === key);
    if (other === undefined) {
      throw notFound(
        `No flow found another value for ${quoted(key)}.`,
        `verdikt label show --task ${shortIdOf(task.id)}`,
      );
    }
    return {
      kind: "do",
      calls: [
        planned("label.dismissFound", {
          input: { taskId: task.id, key },
          about: {
            title: task.title,
            id: task.id,
            detail: `Forgets ${labelText(other)}, found by ${other.by}`,
          },
        }),
      ],
    };
  }
}
