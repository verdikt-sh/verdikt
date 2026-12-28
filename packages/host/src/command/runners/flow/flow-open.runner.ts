import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { FlowNames } from "@repo/host/command/flow-names";

export class FlowOpenRunner implements CommandRunner<"flow open"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"flow open">): Promise<CommandPlan> {
    const { id, title } = await new FlowNames(at).find(words.flow);
    return {
      kind: "do",
      calls: [planned("flow.open", { input: { id }, about: { title } })],
    };
  }
}
