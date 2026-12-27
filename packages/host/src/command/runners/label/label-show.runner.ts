import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { shellWord, table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { shortIdOf } from "@repo/host/command/object-names";
import { labelsOfTask, taskAsked } from "@repo/host/command/task-labels";
import type { LabelledTask } from "@repo/sdk";
import { labelText } from "@repo/sdk/label";

const HAND = "hand";

function setBy({ origin, by }: LabelledTask["labels"][number]): string {
  if (origin === HAND) {
    return by ?? "you";
  }
  return by === null ? origin : `${by} (${origin})`;
}

function labelsText({ taskId, labels, found }: LabelledTask): string {
  const task = `--task ${shortIdOf(taskId)}`;
  return [
    table(labels, {
      none: `No label yet. Add one: verdikt label set client=<name> ${task}`,
      columns: [
        { head: "key", cell: ({ key }) => key, whole: true },
        { head: "value", cell: ({ value }) => value, whole: true },
        { head: "set by", cell: setBy },
      ],
    }),
    ...found.map(
      (label) =>
        `${label.by} found ${labelText(label)}. Take it: verdikt label set ${shellWord(labelText(label))} ${task}. Leave it: verdikt label keep ${label.key} ${task}`,
    ),
  ].join("\n");
}

export class LabelShowRunner implements CommandRunner<"label show"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"label show">): Promise<CommandPlan> {
    const task = await taskAsked(at, shared.task);
    const read = async (): Promise<CommandOutput> => {
      const data = await labelsOfTask(at, task);
      return { data, text: labelsText(data) };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const { host, signal } = at;
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes: [await host.label.watchChanges(undefined, { signal })],
        read,
      }),
    };
  }
}
