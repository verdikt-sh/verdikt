import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { TaskScripts, trustCommand } from "@repo/host/command/task-scripts";

export class ScriptRunRunner implements CommandRunner<"script run"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"script run">): Promise<CommandPlan> {
    const scripts = new TaskScripts(at);
    const named = await scripts.named(words.script, shared);
    const { task, script } = named;
    return {
      kind: "do",
      calls: [
        planned("script.run", {
          input: { taskId: task.id, script },
          about: { title: script, id: script },
        }),
      ],
      lookAgain: `verdikt script logs ${script} --task ${shortIdOf(task.id)}`,
      after: async (answers, { waits }) => {
        const [run] = answers.flatMap((answer) =>
          isAnswerOf("script.run", answer) ? [answer.output] : [],
        );
        if (run?.state.status === "waiting") {
          return {
            data: run,
            text: `The script waits to be trusted.\nNext: ${trustCommand(named)}`,
            exit: COMMAND_EXIT.personNeeded,
          };
        }
        if (waits) {
          return scripts.ended(named);
        }
        return run?.state.status === "absent"
          ? scripts.told(run, named)
          : {
              data: run ?? null,
              text: `Started ${quoted(script)}. Undo: verdikt script stop ${script} --task ${shortIdOf(task.id)}`,
            };
      },
    };
  }
}
