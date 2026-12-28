import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

export class OpenListRunner implements CommandRunner<"open list"> {
  public async plan({
    at: { host },
  }: RunnerInput<"open list">): Promise<CommandPlan> {
    const read = await host.openIn.list();
    return show(
      read,
      table(read.items, {
        none: "No app.",
        columns: [
          { head: "app", cell: ({ name }) => name },
          { head: "kind", cell: ({ kind }) => kind },
          {
            head: "command",
            cell: (item) => (item.kind === "command" ? item.command : null),
          },
          {
            head: "hidden",
            cell: (item) => (item.kind === "command" ? false : item.hidden),
          },
        ],
      }),
    );
  }
}
