import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { ToolNames } from "@repo/host/command/tool-names";

function isIn(name: string, folders: readonly string[]): boolean {
  return (
    folders.length === 0 ||
    folders.some((folder) => name.startsWith(`${folder.replace(/\/+$/u, "")}/`))
  );
}

export class ToolListRunner implements CommandRunner<"tool list"> {
  public async plan({
    words: { folder },
    options: { repo },
    shared,
    at,
  }: RunnerInput<"tool list">): Promise<CommandPlan> {
    const read = async (): Promise<CommandOutput> => {
      const placed = await new ToolNames(at).placed({ repo, personal: false });
      const tools = placed
        .flat()
        .flatMap(({ tool }) => (isIn(tool.name, folder) ? [tool] : []));
      return {
        data: { tools },
        text: table(tools, {
          none: "No tool yet. Write one: verdikt tool write <name> <request>",
          columns: [
            { head: "tool", cell: ({ name }) => name },
            { head: "does", cell: ({ description }) => description },
            { head: "of", cell: ({ repoName }) => repoName ?? "you" },
            {
              head: "state",
              cell: ({ problem, trust }) =>
                problem === null ? trust : "broken",
            },
          ],
        }),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const changes = await at.host.tool.watchCatalog(undefined, {
      signal: at.signal,
    });
    return {
      kind: "watch",
      pieces: afterEachChange({ changes: [changes], read }),
    };
  }
}
