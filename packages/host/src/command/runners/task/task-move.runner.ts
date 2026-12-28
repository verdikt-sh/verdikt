import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class TaskMoveRunner implements CommandRunner<"task move"> {
  public async plan({
    words,
    options,
    at: { names },
  }: RunnerInput<"task move">): Promise<CommandPlan> {
    const task =
      words.task === ""
        ? await names.own("task")
        : await names.find("task", words.task);
    const before =
      options.before === null ? null : await names.find("task", options.before);
    return {
      kind: "do",
      calls: [
        planned("task.move", {
          input: { taskId: task.id, beforeTaskId: before?.id ?? null },
          about: { title: task.title, id: task.id },
        }),
      ],
      after: () => {
        const place =
          before === null
            ? "to the end"
            : `before ${quoted(before.title)} (${shortIdOf(before.id)})`;
        return Promise.resolve({
          data: { taskId: task.id, beforeTaskId: before?.id ?? null },
          text: `Moved ${quoted(task.title)} (${shortIdOf(task.id)}) ${place}.`,
        });
      },
    };
  }
}
