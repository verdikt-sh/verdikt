import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class StorageCancelRunner implements CommandRunner<"storage cancel"> {
  public plan({
    words: { removal },
  }: RunnerInput<"storage cancel">): Promise<CommandPlan> {
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("deviceStorage.undoRemoval", {
          input: { removalId: removal },
          about: { title: removal },
        }),
      ],
    });
  }
}
