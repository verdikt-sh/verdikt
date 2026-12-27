import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { oneLine, table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class ScriptTrustedRunner implements CommandRunner<"script trusted"> {
  public async plan({
    at,
  }: RunnerInput<"script trusted">): Promise<CommandPlan> {
    const trusted = await at.host.script.trusted();
    const personal = [
      ["flows", trusted.personalFlows],
      ["tools", trusted.personalTools],
      ["MCP servers", trusted.personalMcpServers],
    ] as const;
    const mine = personal.flatMap(([kind, names]) =>
      names.length === 0
        ? []
        : [`Personal ${kind}: ${names.map(oneLine).join(", ")}.`],
    );
    return show(
      trusted,
      [
        table(trusted.repos, {
          none: "You trust the scripts, the tools and the MCP servers of no repo.",
          columns: [
            { head: "id", cell: ({ repoId }) => shortIdOf(repoId) },
            { head: "repo", cell: ({ name }) => name },
            {
              head: "scripts",
              cell: ({ scripts }) => scripts.map(({ file }) => file).join(", "),
            },
            {
              head: "flow scripts",
              cell: ({ flowScripts }) => flowScripts.join(", "),
            },
            {
              head: "flows",
              cell: ({ flows }) => flows.join(", "),
            },
            { head: "tools", cell: ({ tools }) => tools.join(", ") },
            {
              head: "mcp servers",
              cell: ({ mcpServers }) => mcpServers.join(", "),
            },
          ],
        }),
        ...(mine.length === 0
          ? []
          : [
              [
                ...mine,
                "To stop trusting them: verdikt script revoke --personal",
              ].join("\n"),
            ]),
      ].join("\n\n"),
    );
  }
}
