import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import {
  gesturesOf,
  refusedGesture,
} from "@repo/host/command/session-gestures";

export class OutputRunner implements CommandRunner<"output"> {
  public plan({ words, at }: RunnerInput<"output">): Promise<CommandPlan> {
    const gestures = gesturesOf(at);
    return Promise.resolve({
      kind: "do",
      calls: [],
      preview: `It would record ${words.outputs.join(", ")}.`,
      after: async () => {
        for (const output of words.outputs) {
          const verdict = await gestures.output(output);
          if (verdict?.accepted !== true) {
            throw refusedGesture(
              verdict?.refusal ?? "Verdikt could not record the output.",
            );
          }
        }
        return { data: { recorded: words.outputs.length }, text: "Recorded." };
      },
    });
  }
}
