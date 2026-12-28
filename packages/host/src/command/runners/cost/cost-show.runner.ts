import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted, table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { ESTIMATED, notKnownText, usdText } from "@repo/host/command/cost-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import { taskAsked } from "@repo/host/command/task-labels";
import type { TaskCost } from "@repo/sdk";

async function costText(
  { host }: Pick<RunnerPlace, "host">,
  { task, cost }: { task: NamedObject; cost: TaskCost },
): Promise<string> {
  const live = (await liveTasks(host)).find(({ id }) => id === task.id);
  const titles = new Map(live?.sessions.map(({ id, title }) => [id, title]));
  return [
    `${quoted(task.title)} cost ${usdText(cost.total.usd)}.`,
    ...notKnownText(cost.total),
    ESTIMATED,
    "",
    table(cost.sessions, {
      none: "No session yet.",
      columns: [
        { head: "session", cell: ({ sessionId }) => shortIdOf(sessionId) },
        {
          head: "cost",
          cell: ({ amount }) => usdText(amount.usd),
          whole: true,
        },
        {
          head: "title",
          cell: ({ sessionId }) => titles.get(sessionId) ?? null,
        },
      ],
    }),
  ].join("\n");
}

export class CostShowRunner implements CommandRunner<"cost show"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"cost show">): Promise<CommandPlan> {
    const { host, signal } = at;
    const task = await taskAsked(at, shared.task);
    const read = async (): Promise<CommandOutput> => {
      const cost = await host.cost.ofTask({ taskId: task.id });
      return {
        data: cost,
        text:
          cost === null
            ? `No cost is known for ${quoted(task.title)}.`
            : await costText(at, { task, cost }),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes: [await host.cost.watchChanges(undefined, { signal })],
        read,
      }),
    };
  }
}
