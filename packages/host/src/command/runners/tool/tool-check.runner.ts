import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { ToolNames } from "@repo/host/command/tool-names";
import type { ToolSummary } from "@repo/sdk";

function checkedSaid({ name, problem }: ToolSummary): string {
  if (problem === null) {
    return `${name}: nothing is wrong.`;
  }
  const at = problem.line === null ? "" : `, line ${String(problem.line)}`;
  return `${name}: ${problem.reason} (${problem.files.join(", ")}${at})`;
}

export class ToolCheckRunner implements CommandRunner<"tool check"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"tool check">): Promise<CommandPlan> {
    const names = new ToolNames(at);
    const found =
      words.tool === null
        ? (await names.placed(options)).flat()
        : [await names.find(words.tool, options)];
    const tools = found.map(({ tool }) => tool);
    const broken = tools.filter(({ problem }) => problem !== null);
    const shown = words.tool === null ? broken : tools;
    return {
      kind: "show",
      output: {
        data: {
          checked: tools.length,
          problems: broken.map(({ name, problem }) => ({ name, problem })),
        },
        text:
          shown.length === 0
            ? `Nothing is wrong with any of the ${String(tools.length)} tools.`
            : shown.map(checkedSaid).join("\n"),
        exit: broken.length === 0 ? COMMAND_EXIT.done : COMMAND_EXIT.refused,
      },
    };
  }
}
