import type {
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { show } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { RunListing } from "@repo/host/command/run-listing";

export class RunListRunner implements CommandRunner<"run list"> {
  public async plan({
    options: { all },
    shared: { task: word },
    at,
  }: RunnerInput<"run list">): Promise<CommandPlan> {
    const listing = new RunListing(at);
    if (all && word !== null) {
      throw mistyped(
        "Give --all or --task, not both.",
        "verdikt help run list",
      );
    }
    const isEvery = all || (word === null && at.own.taskId === null);
    const { data, text } = await listing.read(
      await listing.tasks({ word, all }),
      isEvery,
    );
    return show(data, text);
  }
}
