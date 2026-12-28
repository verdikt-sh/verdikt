import type { RunnersOf } from "@repo/host/command/command-plan";
import { CompletionRunner } from "@repo/host/command/runners/completion/completion.runner";

export const completionRunners: RunnersOf<"completion"> = {
  completion: new CompletionRunner(),
};
