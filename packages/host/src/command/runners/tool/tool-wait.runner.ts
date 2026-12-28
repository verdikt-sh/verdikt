import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { callEnded } from "@repo/host/command/tool-call-text";
import { ToolNames } from "@repo/host/command/tool-names";

export class ToolWaitRunner implements CommandRunner<"tool wait"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"tool wait">): Promise<CommandPlan> {
    const { id } = await new ToolNames(at).call(words.call);
    return { kind: "show", output: await callEnded(at, id) };
  }
}
