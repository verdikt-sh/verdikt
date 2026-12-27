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
    const { personalMcpServers: personal } = trusted;
    return show(
      trusted,
      [
        table(trusted.repos, {
          none: "You trust the scripts and the MCP servers of no repo.",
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
              head: "mcp servers",
              cell: ({ mcpServers }) => mcpServers.join(", "),
            },
          ],
        }),
        ...(personal.length === 0
          ? []
          : [
              `Personal MCP servers: ${personal.map(oneLine).join(", ")}. To stop trusting them: verdikt script revoke --personal`,
            ]),
      ].join("\n\n"),
    );
  }
}
