import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { itemsNamed } from "@repo/host/command/device-kinds";

const HELP = "verdikt help storage remove";

export class StorageRemoveRunner implements CommandRunner<"storage remove"> {
  public plan({ words }: RunnerInput<"storage remove">): Promise<CommandPlan> {
    const items = itemsNamed(words, HELP);
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("deviceStorage.removeItems", {
          input: { items },
          about: { title: words.item.join(", "), detail: words.kind },
        }),
      ],
    });
  }
}
