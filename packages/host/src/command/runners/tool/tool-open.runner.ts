import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { ToolNames } from "@repo/host/command/tool-names";

export class ToolOpenRunner implements CommandRunner<"tool open"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"tool open">): Promise<CommandPlan> {
    const { repoId, title, tool } = await new ToolNames(at).find(
      words.tool,
      options,
    );
    return {
      kind: "do",
      calls: [
        planned("tool.showFile", {
          input: {
            repoId,
            name: tool.name,
            file: tool.file,
            with: options.folder ? "file-manager" : "editor",
          },
          about: { title },
        }),
      ],
    };
  }
}
