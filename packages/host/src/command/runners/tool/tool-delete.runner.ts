import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { ToolNames } from "@repo/host/command/tool-names";

export class ToolDeleteRunner implements CommandRunner<"tool delete"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"tool delete">): Promise<CommandPlan> {
    const names = new ToolNames(at);
    const { repoId, title, tool } = await names.find(words.tool, options);
    const { uses } = await at.host.tool.uses();
    const use = uses.find(
      (one) => one.repoId === repoId && one.name === tool.name,
    );
    const usedBy = [...(use?.usedBy ?? []), ...(use?.allowedIn ?? [])];
    return {
      kind: "do",
      calls: [
        planned("tool.remove", {
          input: { repoId, name: tool.name, file: tool.file },
          about: {
            title,
            detail: [
              `File: ${tool.file}`,
              ...(tool.repoName === null ? [] : [`Repo: ${tool.repoName}`]),
              ...(usedBy.length === 0
                ? []
                : [`Flows that use it: ${[...new Set(usedBy)].join(", ")}`]),
            ].join("\n"),
          },
        }),
      ],
    };
  }
}
