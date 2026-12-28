import { outputOf } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

async function sleepingIn(
  { host }: RunnerPlace,
  taskIds: ReadonlySet<string>,
): Promise<string[]> {
  const { tasks } = await host.task.list();
  return tasks
    .filter(({ id }) => taskIds.has(id))
    .flatMap(({ sessions }) => sessions)
    .filter(({ state }) => state === "off")
    .map(
      ({ id, title }) =>
        `Its session ${quoted(title)} is still off: verdikt session on ${shortIdOf(id)}`,
    );
}

export class TaskOnRunner implements CommandRunner<"task on"> {
  public async plan({
    words,
    line,
    at,
  }: RunnerInput<"task on">): Promise<CommandPlan> {
    const named =
      words.task.length === 0
        ? [await at.names.own("task")]
        : await Promise.all(
            words.task.map((word) => at.names.find("task", word)),
          );
    const calls = named.map(({ id, title }) =>
      planned("task.turn", {
        input: { taskId: id, state: "on" },
        about: { title, id },
      }),
    );
    return {
      kind: "do",
      calls,
      after: async (answers) => {
        const told = outputOf(line.entry, { calls, answers });
        const asleep = await sleepingIn(at, new Set(named.map(({ id }) => id)));
        return { ...told, text: [told.text, ...asleep].join("\n") };
      },
    };
  }
}
