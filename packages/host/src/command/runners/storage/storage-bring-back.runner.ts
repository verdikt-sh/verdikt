import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type CallAnswer,
  type CommandOutput,
  isAnswerOf,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { itemsNamed } from "@repo/host/command/device-kinds";
import { broughtBackText } from "@repo/host/command/device-storage-text";

const HELP = "verdikt help storage bring-back";

function told(answers: readonly CallAnswer[]): CommandOutput | null {
  const [answer] = answers.flatMap((one) =>
    isAnswerOf("deviceStorage.bringBack", one) ? [one.output] : [],
  );
  if (
    answer === undefined ||
    (answer.missing.length === 0 && answer.stayed.length === 0)
  ) {
    return null;
  }
  return {
    data: answer,
    text: broughtBackText(answer),
    exit: answer.stayed.length === 0 ? COMMAND_EXIT.done : COMMAND_EXIT.refused,
  };
}

export class StorageBringBackRunner implements CommandRunner<"storage bring-back"> {
  public plan({
    words,
  }: RunnerInput<"storage bring-back">): Promise<CommandPlan> {
    const items = itemsNamed(words, HELP);
    const title = words.item.join(", ");
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("deviceStorage.bringBack", {
          input: { items },
          about: { title, detail: words.kind },
        }),
      ],
      after: (answers) => Promise.resolve(told(answers)),
    });
  }
}
