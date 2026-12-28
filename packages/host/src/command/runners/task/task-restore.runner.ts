import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import { restoredTask } from "@repo/host/command/restored-task";

export class TaskRestoreRunner implements CommandRunner<"task restore"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"task restore">): Promise<CommandPlan> {
    const { id, title } = await at.names.find("task", words.task);
    if ((await liveTasks(at.host)).some((task) => task.id === id)) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_ARCHIVED",
        message: `${quoted(title)} (${shortIdOf(id)}) is not archived.`,
        help: `verdikt task show ${shortIdOf(id)}`,
      });
    }
    return {
      kind: "do",
      lookAgain: `verdikt task show ${shortIdOf(id)}`,
      calls: [
        planned("task.restore", {
          input: { taskId: id },
          about: { title, id },
        }),
      ],
      after: async (answers, { waits }) => {
        const [restored] = answers.flatMap((answer) =>
          isAnswerOf("task.restore", answer) ? [answer.output] : [],
        );
        return restored === undefined
          ? null
          : restoredTask(at, {
              restored,
              wait: waits,
              back: (short) => `Undo: verdikt task archive ${short}`,
            });
      },
    };
  }
}
