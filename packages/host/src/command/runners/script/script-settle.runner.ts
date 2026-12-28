import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import type { SharedGiven } from "@repo/host/command/command-words";
import { shortIdOf } from "@repo/host/command/object-names";
import { TaskScripts } from "@repo/host/command/task-scripts";

interface SettleInput {
  readonly words: { readonly script: string };
  readonly shared: SharedGiven;
  readonly at: RunnerPlace;
}

const NEEDED = {
  "script.stop": { states: ["starting", "running"], message: "does not run" },
  "script.decline": {
    states: ["waiting"],
    message: "does not ask to run",
  },
} as const;

export class ScriptSettleRunner
  implements CommandRunner<"script stop">, CommandRunner<"script decline">
{
  public constructor(private readonly path: keyof typeof NEEDED) {}

  public async plan({ words, shared, at }: SettleInput): Promise<CommandPlan> {
    const scripts = new TaskScripts(at);
    const { task, script } = await scripts.named(words.script, shared);
    const { state } = await scripts.read({ task, script });
    const { states, message } = NEEDED[this.path];
    if (!states.some((status) => status === state.status)) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `This script ${message}: it is ${state.status}.`,
        help: `verdikt script show ${script} --task ${shortIdOf(task.id)}`,
      });
    }
    return {
      kind: "do",
      calls: [
        planned(this.path, {
          input: { taskId: task.id, script },
          about: { title: script, id: script },
        }),
      ],
      after: () =>
        Promise.resolve(
          this.path === "script.stop"
            ? {
                data: { taskId: task.id, script },
                text: `Stopped ${quoted(script)}. Undo: verdikt script run ${script} --task ${shortIdOf(task.id)}`,
              }
            : null,
        ),
    };
  }
}
