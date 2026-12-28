import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import {
  gesturesOf,
  refusedGesture,
} from "@repo/host/command/session-gestures";

export class FlowCheckRunner implements CommandRunner<"flow check"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"flow check">): Promise<CommandPlan> {
    const verdict = await gesturesOf(at).flowCheck(words.flow);
    if (verdict === null) {
      throw refusedGesture("Verdikt could not check the flow.");
    }
    if (!verdict.checked) {
      throw refusedGesture(verdict.text);
    }
    return {
      kind: "show",
      output: {
        data: verdict,
        text: verdict.text,
        exit: verdict.passed ? COMMAND_EXIT.done : COMMAND_EXIT.refused,
      },
    };
  }
}
