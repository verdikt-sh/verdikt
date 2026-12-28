import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import {
  gesturesOf,
  refusedGesture,
} from "@repo/host/command/session-gestures";

export class FrictionRunner implements CommandRunner<"friction"> {
  public plan({ words, at }: RunnerInput<"friction">): Promise<CommandPlan> {
    const gestures = gesturesOf(at);
    return Promise.resolve({
      kind: "do",
      calls: [],
      preview: "It would report this friction.",
      after: async () => {
        const verdict = await gestures.friction(words.words.join(" "));
        if (!verdict.accepted) {
          throw refusedGesture(verdict.refusal);
        }
        return { data: { reported: true }, text: "Friction reported." };
      },
    });
  }
}
