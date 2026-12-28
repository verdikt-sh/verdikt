import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { ToolNames } from "@repo/host/command/tool-names";

export class ToolStopRunner implements CommandRunner<"tool stop"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"tool stop">): Promise<CommandPlan> {
    const { id, title } = await new ToolNames(at).call(words.call);
    return {
      kind: "do",
      calls: [
        planned("tool.stop", { input: { callId: id }, about: { title, id } }),
      ],
    };
  }
}
